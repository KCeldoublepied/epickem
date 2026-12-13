import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  groupName,
  isPredictionLocked,
  type MatchCrowdPredictions,
  type MatchPredictions,
  type MyPrediction,
  type PredictionInput,
  predictionLockAt,
  PUBLISHED_STATUSES,
  roundLabel,
  type TournamentPredictions,
  winsNeeded,
} from '@epickem/shared';
import { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  MATCH_SELECT,
  PARTICIPANT_SELECT,
  toPublicMatch,
} from '../tournaments/tournament-view.service';
import { byLink, invalidData } from '../tournaments/tournaments.service';

/** Autres pronostics montrés après la fermeture d'un match. */
const CROWD_SHOWN = 100;

/** Match ouvert aux pronostics : ses participants sont connus, sans exempt. */
const PREDICTABLE = {
  status: { not: 'CANCELLED' },
  stage: { predictionMode: { in: ['MATCH', 'BOTH'] } },
  participants: { none: { OR: [{ isBye: true }, { participantId: null }] } },
} satisfies Prisma.MatchWhereInput;

const MINE_SELECT = {
  matchId: true,
  predictedWinnerId: true,
  predictedScore: true,
  status: true,
  pointsAwarded: true,
} satisfies Prisma.PredictionSelect;

/**
 * Pronostics match par match (#18). La fermeture se décide sur l'horloge du serveur, dans la
 * même transaction que l'écriture, le match verrouillé : un lancement ou un résultat saisi au
 * même instant passe avant ou après le pronostic, jamais au milieu.
 */
@Injectable()
export class PredictionsService {
  constructor(private readonly prisma: PrismaService) {}

  /** Matchs du tournoi ouverts aux pronostics ou déjà pronostiqués, avec la répartition du public. */
  async forTournament(slug: string, userId?: string): Promise<TournamentPredictions> {
    const tournament = await this.prisma.tournament.findFirst({
      where: byLink(slug),
      select: { id: true, organizerId: true },
    });
    if (!tournament) throw new NotFoundException('Tournoi introuvable');

    const inTournament = { tournamentId: tournament.id };
    const [matches, lastRounds] = await Promise.all([
      this.prisma.match.findMany({
        where: { ...PREDICTABLE, stage: { ...PREDICTABLE.stage, ...inTournament } },
        select: {
          ...MATCH_SELECT,
          stageId: true,
          predictionsLockAt: true,
          stage: { select: { order: true, name: true, format: true } },
        },
        orderBy: [
          { stage: { order: 'asc' } },
          { bracketSide: { sort: 'asc', nulls: 'first' } },
          { groupLabel: { sort: 'asc', nulls: 'first' } },
          { round: 'asc' },
          { position: 'asc' },
        ],
      }),
      // Dernier tour de chaque côté de chaque phase : « Finale », « Demi-finales »… en découlent.
      this.prisma.match.groupBy({
        by: ['stageId', 'bracketSide'],
        where: { stage: inTournament },
        _max: { round: true },
      }),
    ]);
    const lastRound = new Map(
      lastRounds.map((row) => [`${row.stageId}:${row.bracketSide}`, row._max.round ?? 0]),
    );
    const ids = matches.map((match) => match.id);
    const [crowds, mine] = await Promise.all([
      this.crowds(ids),
      userId
        ? this.prisma.prediction.findMany({
            where: { userId, matchId: { in: ids }, kind: 'MATCH' },
            select: MINE_SELECT,
          })
        : [],
    ]);
    const mineByMatch = new Map(mine.map((row) => [row.matchId, toMine(row)]));

    const now = new Date();
    const predictable = matches.map(({ stage, stageId, predictionsLockAt, ...row }) => {
      const match = { ...toPublicMatch(row), stage };
      const fromEnd = (lastRound.get(`${stageId}:${row.bracketSide}`) ?? row.round) - row.round;
      return {
        matchId: row.id,
        match,
        label:
          (row.groupLabel ? `${groupName(stage.format, row.groupLabel)} · ` : '') +
          roundLabel(stage.format, row.bracketSide, row.round, fromEnd, row.position),
        locked: isPredictionLocked({ ...row, predictionsLockAt }, now),
        locksAt: predictionLockAt({ ...row, predictionsLockAt }),
        crowd: crowds.get(row.id) ?? { total: 0, picks: {} },
        mine: mineByMatch.get(row.id) ?? null,
      };
    });
    const participantIds = new Set(
      predictable.flatMap(({ match }) => match.slots.flatMap((slot) => slot.participantId ?? [])),
    );
    return {
      serverTime: now.toISOString(),
      isOrganizer: userId !== undefined && tournament.organizerId === userId,
      matches: predictable,
      participants: await this.prisma.participant.findMany({
        where: { id: { in: [...participantIds] } },
        select: PARTICIPANT_SELECT,
      }),
    };
  }

  /** Crée ou remplace le pronostic du compte sur ce match, tant qu'il est ouvert. */
  async predict(
    userId: string,
    matchId: string,
    { winnerId, loserScore }: PredictionInput,
  ): Promise<MatchPredictions> {
    await this.prisma.$transaction(async (tx) => {
      const match = await openMatch(tx, matchId, userId);
      const ids = match.participants.map((slot) => slot.participantId as string);
      if (!ids.includes(winnerId)) {
        throw invalidData([
          { path: ['winnerId'], message: 'Ce participant ne joue pas ce match.' },
        ]);
      }
      // Score exact : seulement en duel, et le perdant gagne moins de manches que le vainqueur.
      const needed = winsNeeded(match.bestOf);
      if (loserScore !== null && (ids.length !== 2 || loserScore >= needed)) {
        throw invalidData([
          {
            path: ['loserScore'],
            message:
              ids.length !== 2
                ? 'Pas de score exact pour une partie à plusieurs.'
                : `En ${match.bestOf} manche${match.bestOf > 1 ? 's' : ''}, le perdant en gagne au plus ${needed - 1}.`,
          },
        ]);
      }
      const loserId = ids.find((id) => id !== winnerId) as string;
      const data = {
        predictedWinnerId: winnerId,
        predictedScore:
          loserScore === null ? Prisma.DbNull : { [winnerId]: needed, [loserId]: loserScore },
      };
      await tx.prediction.upsert({
        where: { userId_matchId_kind: { userId, matchId, kind: 'MATCH' } },
        update: data,
        create: { ...data, userId, matchId, stageId: match.stageId, kind: 'MATCH' },
      });
    });
    return this.matchState(matchId, userId);
  }

  /** Retire le pronostic du compte, tant que le match est ouvert. */
  async withdraw(userId: string, matchId: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await openMatch(tx, matchId, userId);
      await tx.prediction.deleteMany({ where: { userId, matchId, kind: 'MATCH' } });
    });
  }

  /**
   * Pronostics des autres spectateurs, une fois le match fermé : avant, les montrer permettrait
   * de copier ceux qui le connaissent le mieux.
   */
  async crowd(slug: string, matchId: string): Promise<MatchCrowdPredictions> {
    const match = await this.prisma.match.findFirst({
      where: { id: matchId, stage: { tournament: byLink(slug) } },
      select: { status: true, predictionsLockAt: true, scheduledAt: true },
    });
    if (!match) throw new NotFoundException('Match introuvable');
    if (!isPredictionLocked(match, new Date())) {
      throw new ConflictException('Les pronostics des autres sont visibles au début du match');
    }
    const where = { matchId, kind: 'MATCH' } as const;
    const [total, rows] = await Promise.all([
      this.prisma.prediction.count({ where }),
      // shortcut: tous les spectateurs, pas encore « les amis » : les groupes privés viendront
      // avec #43 et filtreront ici.
      this.prisma.prediction.findMany({
        where,
        orderBy: [{ user: { displayName: 'asc' } }, { userId: 'asc' }],
        take: CROWD_SHOWN,
        select: { ...MINE_SELECT, user: { select: { username: true, displayName: true } } },
      }),
    ]);
    return {
      total,
      entries: rows.map(({ user, ...row }) => {
        const { winnerId, loserScore, status } = toMine(row);
        return { ...user, winnerId, loserScore, status };
      }),
    };
  }

  private async matchState(matchId: string, userId: string): Promise<MatchPredictions> {
    const match = await this.prisma.match.findUniqueOrThrow({
      where: { id: matchId },
      select: { status: true, predictionsLockAt: true, scheduledAt: true },
    });
    const [crowds, mine] = await Promise.all([
      this.crowds([matchId]),
      this.prisma.prediction.findUnique({
        where: { userId_matchId_kind: { userId, matchId, kind: 'MATCH' } },
        select: MINE_SELECT,
      }),
    ]);
    return {
      matchId,
      locked: isPredictionLocked(match, new Date()),
      locksAt: predictionLockAt(match),
      crowd: crowds.get(matchId) ?? { total: 0, picks: {} },
      mine: mine ? toMine(mine) : null,
    };
  }

  /** Répartition du public : nombre de pronostics par vainqueur choisi, match par match. */
  private async crowds(matchIds: string[]): Promise<Map<string, MatchPredictions['crowd']>> {
    const groups = await this.prisma.prediction.groupBy({
      by: ['matchId', 'predictedWinnerId'],
      where: { matchId: { in: matchIds }, kind: 'MATCH', predictedWinnerId: { not: null } },
      _count: { _all: true },
    });
    const crowds = new Map<string, MatchPredictions['crowd']>();
    for (const { matchId, predictedWinnerId, _count } of groups) {
      const crowd = crowds.get(matchId) ?? { total: 0, picks: {} };
      crowd.total += _count._all;
      crowd.picks[predictedWinnerId as string] = _count._all;
      crowds.set(matchId, crowd);
    }
    return crowds;
  }
}

/**
 * Match verrouillé jusqu'à la fin de la transaction, s'il accepte encore les pronostics de ce
 * compte. Un tournoi privé ou en brouillon répond « introuvable », comme ses pages.
 */
async function openMatch(tx: Prisma.TransactionClient, matchId: string, userId: string) {
  const [row] = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM matches WHERE id = ${matchId}::uuid FOR UPDATE`;
  const match = row
    ? await tx.match.findUnique({
        where: { id: matchId },
        select: {
          stageId: true,
          status: true,
          bestOf: true,
          predictionsLockAt: true,
          scheduledAt: true,
          stage: {
            select: {
              predictionMode: true,
              tournament: { select: { status: true, visibility: true, organizerId: true } },
            },
          },
          participants: { select: { participantId: true, isBye: true } },
        },
      })
    : null;
  const tournament = match?.stage.tournament;
  if (
    !match ||
    !tournament ||
    tournament.visibility === 'PRIVATE' ||
    !(PUBLISHED_STATUSES as readonly string[]).includes(tournament.status)
  ) {
    throw new NotFoundException('Match introuvable');
  }
  if (tournament.organizerId === userId) {
    throw new ForbiddenException(
      'Vous organisez ce tournoi : vous en saisissez les résultats, vous ne pouvez pas pronostiquer',
    );
  }
  if (match.stage.predictionMode === 'BRACKET') {
    throw new ConflictException('Cette phase se pronostique en arbre complet, avant son début');
  }
  if (match.participants.some((slot) => slot.isBye || slot.participantId === null)) {
    throw new ConflictException('Ce match attend encore ses participants');
  }
  if (isPredictionLocked(match, new Date())) {
    throw new ConflictException('Les pronostics de ce match sont fermés : il a commencé');
  }
  return match;
}

function toMine(row: {
  predictedWinnerId: string | null;
  predictedScore: unknown;
  status: MyPrediction['status'];
  pointsAwarded: number | null;
}): MyPrediction {
  const winnerId = row.predictedWinnerId as string;
  const score = row.predictedScore as Record<string, number> | null;
  const loserScore = score
    ? (Object.entries(score).find(([id]) => id !== winnerId)?.[1] ?? null)
    : null;
  return { winnerId, loserScore, status: row.status, points: row.pointsAwarded };
}
