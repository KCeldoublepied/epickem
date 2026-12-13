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
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import {
  type CreateTournamentInput,
  createTournamentSchema,
  type Page,
  type PublicListQuery,
  publicListQuerySchema,
  type PublicParticipant,
  type PublicStage,
  type StageMatches,
  type StageMatchesQuery,
  stageMatchesQuerySchema,
  type TournamentDetail,
  type TournamentSchedule,
  type TournamentSettingsInput,
  tournamentSettingsSchema,
  type TournamentSummary,
} from '@epickem/shared';
import type { AuthUser } from '../auth/auth-user';
import { CurrentUser, Public } from '../auth/auth.decorators';
import { TournamentViewService } from './tournament-view.service';
import { TournamentsService } from './tournaments.service';

@ApiTags('tournaments')
@ApiCookieAuth()
@ApiBearerAuth()
@Controller('tournaments')
export class TournamentsController {
  constructor(
    private readonly tournaments: TournamentsService,
    private readonly view: TournamentViewService,
  ) {}

  @Public()
  @Get()
  list(
    @Query({ schema: publicListQuerySchema }) query: PublicListQuery,
  ): Promise<Page<TournamentSummary>> {
    return this.tournaments.listPublic(query);
  }

  /** Tournoi publié accessible par son lien, répertorié ou non. */
  @Public()
  @Get(':slug')
  findBySlug(@Param('slug') slug: string): Promise<TournamentSummary> {
    return this.tournaments.findBySlug(slug);
  }

  /** Phases du tournoi, avec leurs poules et leur nombre de matchs. */
  @Public()
  @Get(':slug/stages')
  stages(@Param('slug') slug: string): Promise<PublicStage[]> {
    return this.view.stages(slug);
  }

  /** Arbre ou matchs d'une phase, éventuellement d'une seule poule. */
  @Public()
  @Get(':slug/stages/:order/matches')
  stageMatches(
    @Param('slug') slug: string,
    @Param('order', ParseIntPipe) order: number,
    @Query({ schema: stageMatchesQuerySchema }) { group }: StageMatchesQuery,
  ): Promise<StageMatches> {
    return this.view.stageMatches(slug, order, group);
  }

  @Public()
  @Get(':slug/participants')
  participants(@Param('slug') slug: string): Promise<PublicParticipant[]> {
    return this.view.participants(slug);
  }

  /** Matchs en cours, à venir et derniers résultats. */
  @Public()
  @Get(':slug/schedule')
  schedule(@Param('slug') slug: string): Promise<TournamentSchedule> {
    return this.view.schedule(slug);
  }

  /** Création rapide : nom, début et fin. Le reste se règle ensuite avec PUT /tournaments/:id. */
  @Post()
  create(
    @CurrentUser() user: AuthUser,
    @Body({ schema: createTournamentSchema }) body: CreateTournamentInput,
  ): Promise<TournamentDetail> {
    return this.tournaments.create(user.id, body);
  }

  /** Enregistre tous les réglages du tournoi d'un bloc, phases comprises. */
  @Put(':id')
  update(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body({ schema: tournamentSettingsSchema }) body: TournamentSettingsInput,
  ): Promise<TournamentDetail> {
    return this.tournaments.update(user.id, id, body);
  }

  @Post(':id/duplicate')
  duplicate(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<TournamentDetail> {
    return this.tournaments.duplicate(user.id, id);
  }

  @Post(':id/publish')
  @HttpCode(HttpStatus.OK)
  publish(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<TournamentDetail> {
    return this.tournaments.publish(user.id, id);
  }
}
