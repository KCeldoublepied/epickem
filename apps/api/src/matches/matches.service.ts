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
  type BracketMatch,
  generateDoubleElimination,
  generateRoundRobin,
  generateSingleElimination,
  type GroupMatch,
  type MatchRef,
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

/** Écrit le calendrier des poules : des matchs indépendants, sans exempt ni suivant. */
async function saveGroups(
  tx: Prisma.TransactionClient,
  stageId: string,
  matches: readonly GroupMatch[],
): Promise<void> {
  const ids = matches.map(() => randomUUID());
  await tx.match.createMany({
    data: matches.map((match, index) => ({
      id: ids[index] as string,
      stageId,
      groupLabel: match.group,
      round: match.round,
      position: match.position,
      bestOf: match.bestOf,
    })),
  });
  await tx.matchParticipant.createMany({
    data: matches.flatMap((match, index) =>
      match.slots.map((participantId, slot) => ({
        matchId: ids[index] as string,
        slot: slot + 1,
        participantId,
      })),
    ),
  });
}

/**
 * Met un participant (ou un exempt, `null`) à sa place dans un match, puis règle ce match s'il
 * est joué d'office : face à un exempt, le participant passe au suivant, et ainsi de suite. En
 * double élimination, un perdant peut ainsi traverser un tour du tableau perdant sans jouer.
 */
async function place(
  tx: Prisma.TransactionClient,
  matchId: string | null,
  slot: number,
  participantId: string | null,
): Promise<void> {
  if (!matchId) return;
  await tx.matchParticipant.updateMany({
    where: { matchId, slot },
    data: { participantId, isBye: participantId === null, score: null, isWinner: null },
  });
  const match = await tx.match.findUniqueOrThrow({
    where: { id: matchId },
    select: {
      status: true,
      position: true,
      winnerNextMatchId: true,
      winnerNextSlot: true,
      loserNextMatchId: true,
      loserNextSlot: true,
      participants: { select: { id: true, participantId: true, isBye: true } },
    },
  });
  const [a, b] = match.participants;
  if (match.status !== 'SCHEDULED' || !a || !b) return;
  const lone = a.isBye && b.participantId ? b : b.isBye && a.participantId ? a : null;
  if (!lone && !(a.isBye && b.isBye)) return;

  await tx.match.update({ where: { id: matchId }, data: { status: 'COMPLETED' } });
  if (lone) await tx.matchParticipant.update({ where: { id: lone.id }, data: { isWinner: true } });
  await place(
    tx,
    match.winnerNextMatchId,
    match.winnerNextSlot ?? slotFrom(match.position),
    lone?.participantId ?? null,
  );
  await place(tx, match.loserNextMatchId, match.loserNextSlot ?? slotFrom(match.position), null);
}

/**
 * Écrit l'arbre généré par le moteur, simple ou double élimination. Un match désigne ses
 * suivants, qui doivent donc déjà exister : on crée par vagues, en commençant par la fin.
 */
async function saveBracket(
  tx: Prisma.TransactionClient,
  stageId: string,
  matches: readonly BracketMatch[],
): Promise<void> {
  const key = ({ side, round, position }: MatchRef) => `${side ?? ''}.${round}.${position}`;
  const ids = new Map(matches.map((match) => [key(match), randomUUID()]));
  const idOf = (ref: MatchRef | null) => (ref ? (ids.get(key(ref)) ?? null) : null);

  const created = new Set<string>();
  for (let remaining = [...matches]; remaining.length > 0;) {
    const ready = remaining.filter((match) =>
      [match.winnerNext, match.loserNext].every((next) => !next || created.has(key(next))),
    );
    if (ready.length === 0) throw new Error('Arbre circulaire : un match se désigne lui-même');
    await tx.match.createMany({
      data: ready.map((match) => ({
        id: idOf(match) as string,
        stageId,
        round: match.round,
        position: match.position,
        bracketSide: match.side ?? null,
        bestOf: match.bestOf,
        // Face à un exempt (ou entre deux exempts), l'issue est connue : le match est joué.
        status:
          match.winnerId || match.slots.every((slot) => slot.isBye) ? 'COMPLETED' : 'SCHEDULED',
        winnerNextMatchId: idOf(match.winnerNext),
        winnerNextSlot: match.winnerNext?.slot ?? null,
        loserNextMatchId: idOf(match.loserNext),
        loserNextSlot: match.loserNext?.slot ?? null,
      })),
    });
    for (const match of ready) created.add(key(match));
    remaining = remaining.filter((match) => !created.has(key(match)));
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
      const phase = parsed.success ? parsed.data : null;
      if (
        phase?.format !== 'SINGLE_ELIMINATION' &&
        phase?.format !== 'DOUBLE_ELIMINATION' &&
        phase?.format !== 'ROUND_ROBIN'
      ) {
        throw new ConflictException(
          `Une phase « ${STAGE_FORMAT_LABELS[stage.format]} » ne se lance pas encore : ` +
            'élimination simple ou double et poules seulement.',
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
      try {
        if (phase.format === 'ROUND_ROBIN') {
          await saveGroups(tx, stage.id, generateRoundRobin(entrants, phase.settings).matches);
        } else {
          const matches =
            phase.format === 'SINGLE_ELIMINATION'
              ? generateSingleElimination(entrants, phase.settings).matches
              : generateDoubleElimination(entrants, phase.settings).matches;
          await saveBracket(tx, stage.id, matches);
        }
      } catch (error) {
        // Réglage que le moteur ne gère pas encore (qualifiés, placement…) : message prévu pour.
        if (error instanceof RangeError) throw new ConflictException(error.message);
        throw error;
      }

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
          groupLabel: true,
          bestOf: true,
          status: true,
          winnerNextMatchId: true,
          winnerNextSlot: true,
          loserNextMatchId: true,
          loserNextSlot: true,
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
      if (match.status === 'CANCELLED') {
        throw new ConflictException(
          'Ce match n’a pas lieu : la grande finale s’est jouée en un match',
        );
      }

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

      // Grande finale (double élimination) : sa revanche dépend d'elle sans lui être liée.
      const isGrandFinal = match.bracketSide === 'GRAND_FINAL' && match.round === 1;
      const reset = isGrandFinal
        ? await tx.match.findFirst({
            where: { stageId: match.stageId, bracketSide: 'GRAND_FINAL', round: 2 },
            select: { id: true },
          })
        : null;
      const next = [match.winnerNextMatchId, match.loserNextMatchId, reset?.id ?? null].filter(
        (id) => id !== null,
      );
      if (match.status === 'COMPLETED' && next.length > 0) {
        const played = await tx.match.count({
          where: { id: { in: next }, status: { notIn: ['SCHEDULED', 'CANCELLED'] } },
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

      // Correction comprise : la place du match suivant prend le nouveau qualifié. Sans place
      // enregistrée (tournoi ancien), la règle de l'élimination simple.
      await place(
        tx,
        match.winnerNextMatchId,
        match.winnerNextSlot ?? slotFrom(match.position),
        winner.participantId,
      );
      await place(
        tx,
        match.loserNextMatchId,
        match.loserNextSlot ?? slotFrom(match.position),
        loser.participantId,
      );

      // Revanche de grande finale : seulement si le finaliste du tableau perdant (place 2)
      // gagne. Recalculée à chaque saisie, correction comprise.
      if (reset) {
        const needed = winner === second;
        await tx.match.update({
          where: { id: reset.id },
          data: { status: needed ? 'SCHEDULED' : 'CANCELLED' },
        });
        for (const [slot, participant] of [
          [1, first],
          [2, second],
        ] as const) {
          await tx.matchParticipant.updateMany({
            where: { matchId: reset.id, slot },
            data: {
              participantId: needed ? participant.participantId : null,
              score: null,
              isWinner: null,
            },
          });
        }
      }

      await resolvePredictions(tx, matchId, {
        winnerId: winner.participantId as string,
        scores: { [first.participantId]: scores[0], [second.participantId]: scores[1] },
      });

      const { _max } = await tx.match.aggregate({
        where: { stageId: match.stageId, bracketSide: match.bracketSide },
        _max: { round: true },
      });
      const result = (recorded: [number, number]) => ({
        round:
          (match.groupLabel ? `Poule ${match.groupLabel} · ` : '') +
          roundLabel(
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
        where: { stageId: match.stageId, status: { notIn: ['COMPLETED', 'CANCELLED'] } },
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
