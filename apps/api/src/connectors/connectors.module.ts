import { Module } from '@nestjs/common';
import type { TournamentConnector } from '@epickem/shared';
import { LiveModule } from '../live/live.module';
import { TournamentsModule } from '../tournaments/tournaments.module';
import { CONNECTORS, ImportService } from './import.service';
import { ImportsController } from './imports.controller';
import { StartggConnector } from './startgg/startgg.connector';

/** Sources externes de tournois (ADR-0007). Brancher un connecteur : l'ajouter à CONNECTORS. */
@Module({
  imports: [TournamentsModule, LiveModule],
  controllers: [ImportsController],
  providers: [
    StartggConnector,
    {
      provide: CONNECTORS,
      useFactory: (...connectors: TournamentConnector[]) => connectors,
      inject: [StartggConnector],
    },
    ImportService,
  ],
})
export class ConnectorsModule {}
