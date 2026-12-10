import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  type GlobalLeaderboardQuery,
  globalLeaderboardQuerySchema,
  type Leaderboard,
  type LeaderboardQuery,
  leaderboardQuerySchema,
  type SeasonSummary,
} from '@epickem/shared';
import type { AuthUser } from '../auth/auth-user';
import { CurrentUser, Public } from '../auth/auth.decorators';
import { LeaderboardsService } from './leaderboards.service';

/** Classements publics ; connecté, on y trouve aussi sa propre place (`me`). */
@ApiTags('leaderboards')
@Controller()
export class LeaderboardsController {
  constructor(private readonly leaderboards: LeaderboardsService) {}

  @Public()
  @Get('tournaments/:slug/leaderboard')
  tournament(
    @Param('slug') slug: string,
    @Query({ schema: leaderboardQuerySchema }) query: LeaderboardQuery,
    @CurrentUser() user: AuthUser | undefined,
  ): Promise<Leaderboard> {
    return this.leaderboards.forTournament(slug, query, user?.id);
  }

  /** Classement général ; avec `season`, celui d'une saison. */
  @Public()
  @Get('leaderboards')
  global(
    @Query({ schema: globalLeaderboardQuerySchema }) query: GlobalLeaderboardQuery,
    @CurrentUser() user: AuthUser | undefined,
  ): Promise<Leaderboard> {
    return this.leaderboards.global(query, user?.id);
  }

  @Public()
  @Get('seasons')
  seasons(): Promise<SeasonSummary[]> {
    return this.leaderboards.seasons();
  }
}
