import { Body, Controller, Get, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { ThrottlerGuard } from '@nestjs/throttler';
import {
  type ExternalTournamentSummary,
  type ImportSearchQuery,
  importSearchSchema,
  type ImportTournamentInput,
  importTournamentSchema,
  type TournamentSummary,
} from '@epickem/shared';
import { ImportService } from './import.service';

/**
 * Import de tournois depuis une source externe. Réservé aux comptes connectés et limité en
 * fréquence : chaque appel consomme le quota de requêtes de la plateforme chez la source.
 */
@ApiTags('imports')
@ApiCookieAuth()
@ApiBearerAuth()
@UseGuards(ThrottlerGuard)
@Controller('imports')
export class ImportsController {
  constructor(private readonly imports: ImportService) {}

  /** Recherche par nom chez les sources externes. */
  @Get('search')
  search(
    @Query({ schema: importSearchSchema }) { q }: ImportSearchQuery,
  ): Promise<ExternalTournamentSummary[]> {
    return this.imports.search(q);
  }

  /** Importe le tournoi de cette adresse ; s'il l'a déjà été, met ses données à jour. */
  @Post()
  import(
    @Body({ schema: importTournamentSchema }) { url }: ImportTournamentInput,
  ): Promise<TournamentSummary> {
    return this.imports.importFromUrl(url);
  }
}
