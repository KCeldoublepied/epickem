import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Post,
  Put,
} from '@nestjs/common';
import { ApiBearerAuth, ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import {
  type MatchRankingInput,
  matchRankingSchema,
  type MatchResultInput,
  matchResultSchema,
  type StageMatches,
  type TournamentDetail,
} from '@epickem/shared';
import type { AuthUser } from '../auth/auth-user';
import { CurrentUser } from '../auth/auth.decorators';
import { TournamentViewService } from '../tournaments/tournament-view.service';
import { TournamentsService } from '../tournaments/tournaments.service';
import { MatchesService } from './matches.service';

/** Déroulé d'un tournoi interne, par son organisateur (#17). */
@ApiTags('matches')
@ApiCookieAuth()
@ApiBearerAuth()
@Controller()
export class MatchesController {
  constructor(
    private readonly matches: MatchesService,
    private readonly tournaments: TournamentsService,
    private readonly view: TournamentViewService,
  ) {}

  /** Clôt les inscriptions et génère l'arbre de la première phase. */
  @Post('tournaments/:id/start')
  @HttpCode(HttpStatus.OK)
  start(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<TournamentDetail> {
    return this.matches.start(user.id, id);
  }

  /** Tire la ronde suisse suivante, une fois la ronde en cours terminée. */
  @Post('tournaments/:id/next-round')
  @HttpCode(HttpStatus.NO_CONTENT)
  nextRound(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    return this.matches.nextRound(user.id, id);
  }

  /** Saisit ou corrige le résultat d'un match. */
  @Put('tournaments/:id/matches/:matchId/result')
  @HttpCode(HttpStatus.NO_CONTENT)
  reportResult(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('matchId', ParseUUIDPipe) matchId: string,
    @Body({ schema: matchResultSchema }) body: MatchResultInput,
  ): Promise<void> {
    return this.matches.reportResult(user.id, id, matchId, body);
  }

  /** Lance un match : il passe en cours, ce qui ferme ses pronostics. */
  @Post('tournaments/:id/matches/:matchId/start')
  @HttpCode(HttpStatus.NO_CONTENT)
  startMatch(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('matchId', ParseUUIDPipe) matchId: string,
  ): Promise<void> {
    return this.matches.startMatch(user.id, id, matchId);
  }

  /** Saisit ou corrige le classement d'une partie FFA : place et kills de chacun. */
  @Put('tournaments/:id/matches/:matchId/ranking')
  @HttpCode(HttpStatus.NO_CONTENT)
  reportRanking(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('matchId', ParseUUIDPipe) matchId: string,
    @Body({ schema: matchRankingSchema }) body: MatchRankingInput,
  ): Promise<void> {
    return this.matches.reportRanking(user.id, id, matchId, body);
  }

  /** Matchs d'une phase pour l'organisateur, même si le tournoi est privé. */
  @Get('me/tournaments/:id/stages/:order/matches')
  async stageMatches(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('order', ParseIntPipe) order: number,
  ): Promise<StageMatches> {
    await this.tournaments.assertOrganizer(user.id, id);
    return this.view.stageMatchesOf(id, order);
  }
}
