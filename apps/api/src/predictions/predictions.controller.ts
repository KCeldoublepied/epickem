import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Put,
} from '@nestjs/common';
import { ApiBearerAuth, ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import {
  type MatchCrowdPredictions,
  type MatchPredictions,
  type PredictionInput,
  predictionInputSchema,
  type TournamentPredictions,
} from '@epickem/shared';
import type { AuthUser } from '../auth/auth-user';
import { CurrentUser, Public } from '../auth/auth.decorators';
import { PredictionsService } from './predictions.service';

/** Pronostics match par match (#18) : vainqueur et score exact, fermés au début du match. */
@ApiTags('predictions')
@ApiCookieAuth()
@ApiBearerAuth()
@Controller()
export class PredictionsController {
  constructor(private readonly predictions: PredictionsService) {}

  /** Matchs à pronostiquer, répartition du public et, connecté, ses propres pronostics. */
  @Public()
  @Get('tournaments/:slug/predictions')
  forTournament(
    @Param('slug') slug: string,
    @CurrentUser() user: AuthUser | undefined,
  ): Promise<TournamentPredictions> {
    return this.predictions.forTournament(slug, user?.id);
  }

  /** Pronostics des autres spectateurs sur un match, une fois ses pronostics fermés. */
  @Public()
  @Get('tournaments/:slug/matches/:matchId/predictions')
  crowd(
    @Param('slug') slug: string,
    @Param('matchId', ParseUUIDPipe) matchId: string,
  ): Promise<MatchCrowdPredictions> {
    return this.predictions.crowd(slug, matchId);
  }

  /** Crée ou remplace son pronostic, tant que le match n'a pas commencé. */
  @Put('matches/:matchId/prediction')
  predict(
    @CurrentUser() user: AuthUser,
    @Param('matchId', ParseUUIDPipe) matchId: string,
    @Body({ schema: predictionInputSchema }) body: PredictionInput,
  ): Promise<MatchPredictions> {
    return this.predictions.predict(user.id, matchId, body);
  }

  /** Retire son pronostic, tant que le match n'a pas commencé. */
  @Delete('matches/:matchId/prediction')
  @HttpCode(HttpStatus.NO_CONTENT)
  withdraw(
    @CurrentUser() user: AuthUser,
    @Param('matchId', ParseUUIDPipe) matchId: string,
  ): Promise<void> {
    return this.predictions.withdraw(user.id, matchId);
  }
}
