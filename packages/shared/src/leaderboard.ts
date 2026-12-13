import { z } from 'zod';

// Classements des pronostiqueurs (#20) : la somme des points actifs (PointsEntry) de chaque
// compte, sur un tournoi, une saison ou tous les tournois (classement général).

export interface LeaderboardEntry {
  /** Rang partagé en cas d'égalité : 1, 2, 2, 4… */
  rank: number;
  userId: string;
  username: string;
  displayName: string;
  points: number;
}

export interface Leaderboard {
  entries: LeaderboardEntry[];
  /** Nombre de pronostiqueurs classés, toutes pages confondues. */
  total: number;
  /** Place du compte connecté ; null sans connexion ou sans point. */
  me: LeaderboardEntry | null;
}

export const LEADERBOARD_PAGE_SIZE = 50;

/** Paramètres de `GET /tournaments/:slug/leaderboard`. */
export const leaderboardQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(LEADERBOARD_PAGE_SIZE),
  offset: z.coerce.number().int().min(0).max(1_000_000).default(0),
});
export type LeaderboardQuery = z.infer<typeof leaderboardQuerySchema>;

/** Paramètres de `GET /leaderboards` : classement général, ou d'une saison. */
export const globalLeaderboardQuerySchema = leaderboardQuerySchema.extend({
  season: z.uuid().optional(),
});
export type GlobalLeaderboardQuery = z.infer<typeof globalLeaderboardQuerySchema>;

export interface SeasonSummary {
  id: string;
  name: string;
  /** Dates ISO 8601 (UTC). */
  startsAt: string;
  endsAt: string;
}
