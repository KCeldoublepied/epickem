import { Module } from '@nestjs/common';
import { TournamentsModule } from '../tournaments/tournaments.module';
import { LiveGateway } from './live.gateway';

@Module({
  imports: [TournamentsModule],
  providers: [LiveGateway],
  exports: [LiveGateway],
})
export class LiveModule {}
