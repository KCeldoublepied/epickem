import { Module } from '@nestjs/common';
import { LiveModule } from '../live/live.module';
import { TournamentsModule } from '../tournaments/tournaments.module';
import { MatchesController } from './matches.controller';
import { MatchesService } from './matches.service';

@Module({
  imports: [TournamentsModule, LiveModule],
  controllers: [MatchesController],
  providers: [MatchesService],
})
export class MatchesModule {}
