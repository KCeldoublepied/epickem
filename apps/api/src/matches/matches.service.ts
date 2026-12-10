import { randomUUID } from 'node:crypto';
import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import {
  type MatchResultInput,
  roundLabel,
  STAGE_FORMAT_LABELS,
  stageInputSchema,
  type TournamentDetail,
  winsNeeded,
} from '@epickem/shared';
import {
  generateSingleElimination,
  type MatchRef,
  type SingleEliminationState,
} from '@epickem/tournament-engine';
import { recordAudit } from '../audit/audit';
import type { Prisma } from '../generated/prisma/client';
import { LiveGateway } from '../live/live.gateway';
import { PrismaService } from '../prisma/prisma.service';
import { invalidData, TournamentsService } from '../tournaments/tournaments.service';
import { predictionOutcome } from './prediction-outcome';

/**
 * Verrouille le tournoi jusqu'à la fin de la transaction : lancement et résultats passent un par
 * un, sinon deux saisies simultanées feraient avancer deux vainqueurs dans la même place.
 */
async function lockStatus(tx: Prisma.TransactionClient, tournamentId: string): Promise<string> {
  const [row] = await tx.$queryRaw<{ status: string }[]>`
    SELECT status::text FROM tournaments WHERE id = ${tournamentId}::uuid FOR UPDATE`;
  if (!row) throw new NotFoundException('Tournoi introuvable');
  return row.status;
}

/** Place d'un qualifié dans le match suivant : le match impair va en place 1, le pair en 2. */
const slotFrom = (position: number) => (position % 2 === 1 ? 1 : 2);

/**
 * Écrit l'arbre généré par le moteur. Les tours sont créés du dernier au premier : un match
 * désigne le suivant, qui doit donc déjà exister.
 */
async function saveBracket(
  tx: Prisma.TransactionClient,
  stageId: string,
  { matches, rounds }: SingleEliminationState,
): Promise<void> {
  const key = ({ round, position }: MatchRef) => `${round}.${position}`;
  const ids = new Map(matches.map((match) => [key(match), randomUUID()]));
  const idOf = (ref: MatchRef | null) => (ref ? (ids.get(key(ref)) ?? null) : null);

  for (let round = rounds; round >= 1; round--) {
    await tx.match.createMany({
      data: matches
        .filter((match) => match.round === round)
        .map((match) => ({
          id: idOf(match) as string,
          stageId,
          round: match.round,
          position: match.position,
          bestOf: match.bestOf,
          // Face à un exempt, le vainqueur est connu d'office : le match est joué.
          status: match.winnerId ? 'COMPLETED' : 'SCHEDULED',
          winnerNextMatchId: idOf(match.winnerNext),
          loserNextMatchId: idOf(match.loserNext),
        })),
    });
  }
  await tx.matchParticipant.createMany({
    data: matches.flatMap((match) =>
      match.slots.map(({ entrantId, isBye }, index) => ({
        matchId: idOf(match) as string,
        slot: index + 1,
        participantId: entrantId,
        isBye,
        isWinner: match.winnerId ? entrantId === match.winnerId : null,
      })),
    ),
  });
}

/**
 * Lancement d'un tournoi et saisie des résultats par son organisateur (#17). Chaque écriture se
 * fait dans une transaction ; les spectateurs sont prévenus une fois celle-ci validée (ADR-0009).
 */
@Injectable()
export class MatchesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tournaments: TournamentsService,
    private readonly live: LiveGateway,
  ) {}

  /** Clôt les inscriptions et génère l'arbre de la première phase avec les participants actifs. */
  async start(userId: string, tournamentId: string): Promise<TournamentDetail> {
    await this.tournaments.assertOrganizer(userId, tournamentId);
    await this.prisma.$transaction(async (tx) => {
      if ((await lockStatus(tx, tournamentId)) !== 'REGISTRATION') {
        throw new ConflictException('Seul un tournoi publié et pas encore lancé peut être lancé');
      }
      const stage = await tx.stage.findFirst({
        where: { tournamentId, order: 1 },
        select: { id: true, name: true, format: true, settings: true },
      });
      if (!stage) throw new ConflictException('Définissez d’abord la structure du tournoi');
      const parsed = stageInputSchema.safeParse(stage);
      if (!parsed.success || parsed.data.format !== 'SINGLE_ELIMINATION') {
        throw new ConflictException(
          `Une phase « ${STAGE_FORMAT_LABELS[stage.format]} » ne se lance pas encore : ` +
            'seule l’élimination simple est prête.',
        );
      }

      // Sans tête de série, l'ordre d'inscription : c'est l'ordre attendu par le moteur.
      const entrants = await tx.participant.findMany({
        where: { tournamentId, status: 'ACTIVE' },
        select: { id: true, seed: true },
        orderBy: [{ seed: { sort: 'asc', nulls: 'last' } }, { registration: { createdAt: 'asc' } }],
      });
      if (entrants.length < 2) {
        throw new ConflictException('Il faut au moins 2 participants pour lancer le tournoi');
      }
      let bracket: SingleEliminationState;
      try {
        bracket = generateSingleElimination(entrants, parsed.data.settings);
      } catch (error) {
        // Réglage que le moteur ne gère pas encore (qualifiés, placement…) : message prévu pour.
        if (error instanceof RangeError) throw new ConflictException(error.message);
        throw error;
      }

      await saveBracket(tx, stage.id, bracket);
      await tx.stage.update({ where: { id: stage.id }, data: { status: 'IN_PROGRESS' } });
      await tx.tournament.update({ where: { id: tournamentId }, data: { status: 'IN_PROGRESS' } });
      await recordAudit(tx, {
        action: 'tournament.started',
        actorId: userId,
        tournamentId,
        entityType: 'tournament',
        entityId: tournamentId,
        before: null,
        after: { participants: entrants.length },
      });
    });
    this.live.bracketUpdated(tournamentId);
    return this.tournaments.findOrganizedBy(userId, tournamentId);
  }

  /**
   * Résultat d'un duel : le vainqueur passe au match suivant, le perdant d'une demi-finale va en
   * petite finale, et les pronostics du match sont résolus. Une correction reste possible tant
   * que le match suivant n'est pas joué.
   */
  async reportResult(
    userId: string,
    tournamentId: string,
    matchId: string,
    { scores }: MatchResultInput,
  ): Promise<void> {
    await this.tournaments.assertOrganizer(userId, tournamentId);
    await this.prisma.$transaction(async (tx) => {
      const status = await lockStatus(tx, tournamentId);
      if (status !== 'IN_PROGRESS' && status !== 'COMPLETED') {
        throw new ConflictException('Lancez le tournoi avant de saisir des résultats');
      }
      const match = await tx.match.findFirst({
        where: { id: matchId, stage: { tournamentId } },
        select: {
          stageId: true,
          round: true,
          position: true,
          bracketSide: true,
          bestOf: true,
          status: true,
          winnerNextMatchId: true,
          loserNextMatchId: true,
          stage: { select: { format: true } },
          participants: {
            select: {
              id: true,
              participantId: true,
              isBye: true,
              score: true,
              participant: { select: { displayName: true } },
            },
            orderBy: { slot: 'asc' },
          },
        },
      });
      if (!match) throw new NotFoundException('Match introuvable');

      const [first, second] = match.participants;
      if (!first?.participantId || !second?.participantId) {
        throw new ConflictException(
          first?.isBye || second?.isBye
            ? 'Match contre un exempt : le qualifié passe d’office'
            : 'Ce match attend encore ses deux participants',
        );
      }
      const needed = winsNeeded(match.bestOf);
      if (Math.max(...scores) !== needed || scores[0] === scores[1]) {
        throw invalidData([
          {
            path: ['scores'],
            message: `En ${match.bestOf} manche${match.bestOf > 1 ? 's' : ''}, le vainqueur en gagne ${needed}, le perdant moins.`,
          },
        ]);
      }

      const next = [match.winnerNextMatchId, match.loserNextMatchId].filter((id) => id !== null);
      if (match.status === 'COMPLETED' && next.length > 0) {
        const played = await tx.match.count({
          where: { id: { in: next }, status: { not: 'SCHEDULED' } },
        });
        if (played > 0) {
          throw new ConflictException(
            'Le match suivant est déjà joué : corriger ce résultat demande un recalcul en cascade (#40)',
          );
        }
      }

      const [winner, loser] = scores[0] > scores[1] ? [first, second] : [second, first];
      for (const [slot, score] of [
        [first, scores[0]],
        [second, scores[1]],
      ] as const) {
        await tx.matchParticipant.update({
          where: { id: slot.id },
          data: { score, isWinner: slot === winner },
        });
      }
      await tx.match.update({
        where: { id: matchId },
        data: { status: 'COMPLETED', completedAt: new Date() },
      });

      // Correction comprise : la place du match suivant prend le nouveau qualifié.
      const advance = (nextMatchId: string | null, participantId: string | null) =>
        nextMatchId &&
        tx.matchParticipant.updateMany({
          where: { matchId: nextMatchId, slot: slotFrom(match.position) },
          data: { participantId, score: null, isWinner: null },
        });
      await advance(match.winnerNextMatchId, winner.participantId);
      await advance(match.loserNextMatchId, loser.participantId);

      await resolvePredictions(tx, matchId, {
        winnerId: winner.participantId as string,
        scores: { [first.participantId]: scores[0], [second.participantId]: scores[1] },
      });

      const { _max } = await tx.match.aggregate({
        where: { stageId: match.stageId, bracketSide: match.bracketSide },
        _max: { round: true },
      });
      const result = (recorded: [number, number]) => ({
        round: roundLabel(
          match.stage.format,
          match.bracketSide,
          match.round,
          (_max.round ?? match.round) - match.round,
          match.position,
        ),
        players: [first.participant?.displayName ?? '', second.participant?.displayName ?? ''] as [
          string,
          string,
        ],
        scores: recorded,
      });
      const audit = {
        actorId: userId,
        tournamentId,
        entityType: 'match',
        entityId: matchId,
      } as const;
      if (match.status === 'COMPLETED' && first.score !== null && second.score !== null) {
        await recordAudit(tx, {
          ...audit,
          action: 'match.result_corrected',
          before: result([first.score, second.score]),
          after: result(scores),
        });
      } else {
        await recordAudit(tx, {
          ...audit,
          action: 'match.result_recorded',
          before: null,
          after: result(scores),
        });
      }

      // shortcut: une seule phase lancée à la fois ; enchaîner les phases relève de #31.
      const remaining = await tx.match.count({
        where: { stageId: match.stageId, status: { not: 'COMPLETED' } },
      });
      if (remaining === 0) {
        await tx.stage.update({ where: { id: match.stageId }, data: { status: 'COMPLETED' } });
        await tx.tournament.update({ where: { id: tournamentId }, data: { status: 'COMPLETED' } });
      }
    });
    this.live.bracketUpdated(tournamentId);
  }
}

/**
 * Statut des pronostics du match ; une correction les réévalue. Les points qui en découlent
 * relèvent du barème (#19), qui les calculera ici même et préviendra les classements.
 */
async function resolvePredictions(
  tx: Prisma.TransactionClient,
  matchId: string,
  result: Parameters<typeof predictionOutcome>[1],
): Promise<void> {
  const predictions = await tx.prediction.findMany({
    where: { matchId, kind: 'MATCH' },
    select: { id: true, predictedWinnerId: true, predictedScore: true },
  });
  for (const status of ['CORRECT', 'PARTIAL', 'WRONG'] as const) {
    const ids = predictions
      .filter((prediction) => predictionOutcome(prediction, result) === status)
      .map(({ id }) => id);
    if (ids.length > 0)
      await tx.prediction.updateMany({ where: { id: { in: ids } }, data: { status } });
  }
}
