import { Injectable, NotFoundException } from '@nestjs/common';
import {
  type GlobalLeaderboardQuery,
  type Leaderboard,
  type LeaderboardEntry,
  type LeaderboardQuery,
  PUBLISHED_STATUSES,
  type SeasonSummary,
} from '@epickem/shared';
import { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { TournamentsService } from '../tournaments/tournaments.service';

/**
 * Tournois qui comptent dans les classements de saison et général : ceux de la liste publique.
 * Un tournoi privé ou non répertorié n'a que son propre classement : sinon, il suffirait d'en
 * organiser un en petit comité pour gonfler son rang général.
 */
const LISTED = Prisma.sql`t.visibility::text = 'PUBLIC'
  AND t.status::text IN (${Prisma.join([...PUBLISHED_STATUSES])})`;

/**
 * Classements des pronostiqueurs (#20) : somme des points actifs de chaque compte. Ils sont
 * calculés à la lecture et jamais stockés (docs/technique/modele-donnees.md) : un nouveau point
 * ou une correction (entrée remplacée, ADR-0009) s'y voit à la requête suivante.
 */
@Injectable()
export class LeaderboardsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tournaments: TournamentsService,
  ) {}

  /** Classement d'un tournoi accessible par son lien, même non répertorié. */
  async forTournament(
    slug: string,
    query: LeaderboardQuery,
    userId: string | undefined,
  ): Promise<Leaderboard> {
    const tournamentId = await this.tournaments.findPublicId(slug);
    return this.rank(Prisma.sql`pe.tournament_id = ${tournamentId}::uuid`, query, userId);
  }

  /** Classement général, ou d'une saison. */
  async global(
    { season, ...query }: GlobalLeaderboardQuery,
    userId: string | undefined,
  ): Promise<Leaderboard> {
    if (season === undefined) return this.rank(LISTED, query, userId);
    const exists = await this.prisma.season.count({ where: { id: season } });
    if (!exists) throw new NotFoundException('Saison introuvable');
    return this.rank(Prisma.sql`${LISTED} AND t.season_id = ${season}::uuid`, query, userId);
  }

  /** shortcut: pas de pagination, une saison dure des mois ; à paginer si elles se multiplient. */
  async seasons(): Promise<SeasonSummary[]> {
    const rows = await this.prisma.season.findMany({
      orderBy: [{ startsAt: 'desc' }, { id: 'asc' }],
      select: { id: true, name: true, startsAt: true, endsAt: true },
    });
    return rows.map((row) => ({
      ...row,
      startsAt: row.startsAt.toISOString(),
      endsAt: row.endsAt.toISOString(),
    }));
  }

  private async rank(
    scope: Prisma.Sql,
    { limit, offset }: LeaderboardQuery,
    userId: string | undefined,
  ): Promise<Leaderboard> {
    // Rang partagé à égalité de points (1, 2, 2, 4) ; à égalité, ordre alphabétique stable.
    const ranked = Prisma.sql`
      WITH totals AS (
        SELECT pe.user_id, SUM(pe.points)::int AS points
        FROM points_entries pe
        JOIN tournaments t ON t.id = pe.tournament_id
        WHERE pe.superseded_at IS NULL AND ${scope}
        GROUP BY pe.user_id
      )
      SELECT RANK() OVER (ORDER BY totals.points DESC)::int AS rank,
        u.id AS "userId", u.username, u.display_name AS "displayName", totals.points
      FROM totals
      JOIN users u ON u.id = totals.user_id`;

    const [entries, [count], me] = await Promise.all([
      this.prisma.$queryRaw<LeaderboardEntry[]>`
        SELECT * FROM (${ranked}) r
        ORDER BY r.rank, r."displayName", r."userId"
        LIMIT ${limit} OFFSET ${offset}`,
      this.prisma.$queryRaw<{ total: number }[]>`SELECT COUNT(*)::int AS total FROM (${ranked}) r`,
      userId
        ? this.prisma.$queryRaw<LeaderboardEntry[]>`
            SELECT * FROM (${ranked}) r WHERE r."userId" = ${userId}::uuid`
        : [],
    ]);
    return { entries, total: count?.total ?? 0, me: me[0] ?? null };
  }
}
