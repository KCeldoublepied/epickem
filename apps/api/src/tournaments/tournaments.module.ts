import { Module } from '@nestjs/common';
import { MyTournamentsController } from './my-tournaments.controller';
import { RegistrationsController } from './registrations.controller';
import { RegistrationsService } from './registrations.service';
import { TournamentsController } from './tournaments.controller';
import { TournamentViewService } from './tournament-view.service';
import { TournamentsService } from './tournaments.service';

@Module({
  controllers: [TournamentsController, MyTournamentsController, RegistrationsController],
  providers: [TournamentsService, RegistrationsService, TournamentViewService],
  exports: [TournamentsService, TournamentViewService],
})
export class TournamentsModule {}
