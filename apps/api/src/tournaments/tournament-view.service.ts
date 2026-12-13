import { Injectable } from '@nestjs/common';
import {
  type PublicMatch,
  type PublicParticipant,
  type PublicStage,
  SCHEDULE_LIMIT,
  type ScheduledMatch,
  type StageMatches,
  tableRules,
  type TournamentSchedule,
} from '@epickem/shared';
import type { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { TournamentsService } from './tournaments.service';

export const MATCH_SELECT = {
  id: true,
  round: true,
  position: true,
  bracketSide: true,
  groupLabel: true,
  bestOf: true,
  status: true,
  scheduledAt: true,
  startedAt: true,
  completedAt: true,
  winnerNextMatchId: true,
  loserNextMatchId: true,
  participants: {
    select: {
      participantId: true,
      isBye: true,
      score: true,
      isWinner: true,
      placement: true,
      points: true,
    },
    orderBy: { slot: 'asc' },
  },
} satisfies Prisma.MatchSelect;

type MatchRow = Prisma.MatchGetPayload<{ select: typeof MATCH_SELECT }>;

export const PARTICIPANT_SELECT = { id: true, displayName: true, seed: true } as const;

/** Ordre d'affichage d'une phase : côté de l'arbre, poule, tour, position. */
const MATCH_ORDER: Prisma.MatchOrderByWithRelationInput[] = [
  { bracketSide: { sort: 'asc', nulls: 'first' } },
  { groupLabel: { sort: 'asc', nulls: 'first' } },
  { round: 'asc' },
  { position: 'asc' },
];

/**
 * Déroulé public d'un tournoi publié : phases, arbres, participants et planning (#22).
 * Même règle d'accès que la fiche du tournoi : public ou non répertorié, jamais un brouillon.
 */
@Injectable()
export class TournamentViewService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tournaments: TournamentsService,
  ) {}

  async stages(slug: string): Promise<PublicStage[]> {
    const tournamentId = await this.tournaments.findPublicId(slug);
    const [stages, groups, counts, entrants] = await Promise.all([
      this.prisma.stage.findMany({
        where: { tournamentId },
        select: {
          id: true,
          order: true,
          name: true,
          format: true,
          status: true,
          settings: true,
          _count: { select: { matches: true } },
        },
        orderBy: { order: 'asc' },
      }),
      this.prisma.match.groupBy({
        by: ['stageId', 'groupLabel'],
        where: { stage: { tournamentId }, groupLabel: { not: null } },
      }),
      this.prisma.match.groupBy({
        by: ['stageId', 'status'],
        where: { stage: { tournamentId }, participants: { none: { isBye: true } } },
        _count: { _all: true },
      }),
      this.prisma.participant.count({ where: { tournamentId, status: 'ACTIVE' } }),
    ]);
    // Ronde suisse : les rondes à venir ne sont pas encore tirées, mais elles se joueront.
    const swissTotal = (settings: unknown) =>
      ((settings as { rounds?: number } | null)?.rounds ?? 0) * Math.floor(entrants / 2);
    const count = (stageId: string, status?: string) =>
      counts
        .filter((row) => row.stageId === stageId && (status === undefined || row.status === status))
        .reduce((sum, row) => sum + row._count._all, 0);
    return stages.map(({ _count, settings, ...stage }) => ({
      ...stage,
      matchCount: _count.matches,
      table: tableRules(stage.format, settings),
      // Une revanche de grande finale inutile (annulée) n'est pas un match à jouer.
      progress: {
        played: count(stage.id, 'COMPLETED'),
        total:
          stage.format === 'SWISS' && stage.status !== 'PENDING'
            ? swissTotal(settings)
            : count(stage.id) - count(stage.id, 'CANCELLED'),
      },
      groups: groups
        .filter((group) => group.stageId === stage.id)
        .map((group) => group.groupLabel as string)
        .sort(byGroupLabel),
    }));
  }

  /** Matchs d'une phase, ou d'une seule de ses poules. */
  async stageMatches(slug: string, order: number, group?: string): Promise<StageMatches> {
    return this.stageMatchesOf(await this.tournaments.findPublicId(slug), order, group);
  }

  /** Comme `stageMatches`, sans règle d'accès : à l'appelant de la vérifier. */
  async stageMatchesOf(tournamentId: string, order: number, group?: string): Promise<StageMatches> {
    const rows = await this.prisma.match.findMany({
      where: { stage: { tournamentId, order }, ...(group !== undefined && { groupLabel: group }) },
      select: MATCH_SELECT,
      orderBy: MATCH_ORDER,
    });
    const matches = rows.map(toPublicMatch);
    return { matches, participants: await this.participantsOf(matches) };
  }

  async participants(slug: string): Promise<PublicParticipant[]> {
    const tournamentId = await this.tournaments.findPublicId(slug);
    return this.prisma.participant.findMany({
      where: { tournamentId, status: 'ACTIVE' },
      select: PARTICIPANT_SELECT,
      orderBy: [{ seed: { sort: 'asc', nulls: 'last' } }, { displayName: 'asc' }],
    });
  }

  /** Matchs en cours, prochains matchs dont les adversaires sont connus, derniers résultats. */
  async schedule(slug: string): Promise<TournamentSchedule> {
    const tournamentId = await this.tournaments.findPublicId(slug);
    const select = {
      ...MATCH_SELECT,
      stage: { select: { order: true, name: true, format: true } },
    };
    const inTournament = { stage: { tournamentId } };
    const [live, upcoming, recent] = await Promise.all([
      this.prisma.match.findMany({
        where: { ...inTournament, status: 'LIVE' },
        select,
        orderBy: [{ startedAt: { sort: 'asc', nulls: 'last' } }, ...MATCH_ORDER],
        take: SCHEDULE_LIMIT,
      }),
      this.prisma.match.findMany({
        where: {
          ...inTournament,
          status: 'SCHEDULED',
          // Un match à venir n'est utile au planning que si ses adversaires sont connus.
          participants: { some: {}, every: { participantId: { not: null } } },
        },
        select,
        orderBy: [
          { scheduledAt: { sort: 'asc', nulls: 'last' } },
          { stage: { order: 'asc' } },
          ...MATCH_ORDER,
        ],
        take: SCHEDULE_LIMIT,
      }),
      this.prisma.match.findMany({
        // Sans les exempts : un qualifié d'office n'est pas un résultat à annoncer.
        where: { ...inTournament, status: 'COMPLETED', participants: { none: { isBye: true } } },
        select,
        // Phase d'abord : une source corrige parfois un score des jours plus tard, ce qui
        // ferait passer un match de poule avant la grande finale.
        orderBy: [
          { stage: { order: 'desc' } },
          { completedAt: { sort: 'desc', nulls: 'last' } },
          { round: 'desc' },
        ],
        take: SCHEDULE_LIMIT,
      }),
    ]);
    const withStage = ({ stage, ...row }: MatchRow & { stage: ScheduledMatch['stage'] }) => ({
      ...toPublicMatch(row),
      stage,
    });
    const schedule = { live: live.map(withStage), upcoming: upcoming.map(withStage) };
    const done = recent.map(withStage);
    return {
      ...schedule,
      recent: done,
      participants: await this.participantsOf([...schedule.live, ...schedule.upcoming, ...done]),
    };
  }

  private participantsOf(matches: PublicMatch[]): Promise<PublicParticipant[]> {
    const ids = new Set(
      matches.flatMap((match) => match.slots.flatMap((slot) => slot.participantId ?? [])),
    );
    return this.prisma.participant.findMany({
      where: { id: { in: [...ids] } },
      select: PARTICIPANT_SELECT,
    });
  }
}

/** Poules "A" < "B" < … < "Z" < "AA", et "2" < "10" quand elles sont numérotées. */
function byGroupLabel(a: string, b: string): number {
  return a.length - b.length || a.localeCompare(b, 'fr', { numeric: true });
}

const iso = (date: Date | null) => date?.toISOString() ?? null;

export function toPublicMatch({ participants, ...row }: MatchRow): PublicMatch {
  return {
    ...row,
    scheduledAt: iso(row.scheduledAt),
    startedAt: iso(row.startedAt),
    completedAt: iso(row.completedAt),
    slots: participants,
  };
}
