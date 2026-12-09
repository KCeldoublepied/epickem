import { NotFoundException } from '@nestjs/common';
import {
  ConnectedSocket,
  MessageBody,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import {
  LIVE_EVENTS,
  type TournamentLiveEvent,
  type WatchTournamentAck,
  watchTournamentSchema,
} from '@epickem/shared';
import type { Server, Socket } from 'socket.io';
import { Public } from '../auth/auth.decorators';
import { TournamentsService } from '../tournaments/tournaments.service';

const tournamentRoom = (tournamentId: string) => `tournament:${tournamentId}`;
const LEADERBOARDS_ROOM = 'leaderboards';

/**
 * Temps réel (#21, ADR-0005) : une salle par tournoi, une pour les classements généraux et de
 * saison. Les clients ne font que s'abonner ; toutes les écritures passent par l'API REST.
 *
 * Les services qui modifient résultats ou points appellent `bracketUpdated` et
 * `leaderboardUpdated` une fois leur transaction validée (ADR-0009) : un client prévenu trop
 * tôt rechargerait des données pas encore écrites.
 *
 * shortcut: une seule instance d'API, donc pas d'adaptateur Redis ; le brancher
 * (@socket.io/redis-adapter, ADR-0005) avant d'en démarrer plusieurs.
 */
@Public()
@WebSocketGateway()
export class LiveGateway {
  @WebSocketServer() private readonly server!: Server;

  constructor(private readonly tournaments: TournamentsService) {}

  /** Même règle que la page publique : publié, et public ou non répertorié. */
  @SubscribeMessage(LIVE_EVENTS.watchTournament)
  async watchTournament(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: unknown,
  ): Promise<WatchTournamentAck> {
    const slug = watchTournamentSchema.safeParse(body);
    if (!slug.success) return { error: 'Tournoi introuvable' };
    try {
      const tournamentId = await this.tournaments.findPublicId(slug.data);
      await client.join(tournamentRoom(tournamentId));
      return { tournamentId };
    } catch (error) {
      if (error instanceof NotFoundException) return { error: 'Tournoi introuvable' };
      throw error;
    }
  }

  @SubscribeMessage(LIVE_EVENTS.watchLeaderboards)
  async watchLeaderboards(@ConnectedSocket() client: Socket): Promise<true> {
    await client.join(LEADERBOARDS_ROOM);
    return true;
  }

  /** Résultats, arbre ou planning du tournoi modifiés. */
  bracketUpdated(tournamentId: string): void {
    this.server
      .to(tournamentRoom(tournamentId))
      .emit(LIVE_EVENTS.bracketUpdated, { tournamentId } satisfies TournamentLiveEvent);
  }

  /** Points du tournoi modifiés : son classement, et peut-être ceux de sa saison et le général. */
  leaderboardUpdated(tournamentId: string): void {
    this.server
      .to(tournamentRoom(tournamentId))
      .emit(LIVE_EVENTS.leaderboardUpdated, { tournamentId } satisfies TournamentLiveEvent);
    // Sans identifiant : un tournoi non répertorié ne doit pas se révéler aux autres salles.
    this.server.to(LEADERBOARDS_ROOM).emit(LIVE_EVENTS.leaderboardUpdated);
  }
}
