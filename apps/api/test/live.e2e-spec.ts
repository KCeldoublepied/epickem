import type { AddressInfo } from 'node:net';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { io, type Socket } from 'socket.io-client';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { LIVE_EVENTS, type TournamentLiveEvent, type WatchTournamentAck } from '@epickem/shared';
import { AppModule } from '../src/app.module';
import { validateEnv } from '../src/config/env';
import { LiveGateway } from '../src/live/live.gateway';
import { PrismaService } from '../src/prisma/prisma.service';

// Vrai serveur Socket.io et vrais clients, sur une vraie base PostgreSQL.
// Lettre propre au fichier : deux fichiers lancés dans la même milliseconde ne se mélangent pas.
const run = `v${Date.now().toString(36)}`;

describe('temps réel', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let live: LiveGateway;
  let url: string;
  const clients: Socket[] = [];
  const ids: Record<'open' | 'other' | 'draft', string> = { open: '', other: '', draft: '' };
  const slug = (name: keyof typeof ids) => `${name}-${run}`;

  /** Client connecté ; fermé après chaque test. */
  async function connect(): Promise<Socket> {
    const client = io(url, { transports: ['websocket'], forceNew: true });
    clients.push(client);
    await new Promise<void>((resolve, reject) => {
      client.once('connect', resolve);
      client.once('connect_error', reject);
    });
    return client;
  }

  const watch = (client: Socket, body: unknown) =>
    client
      .timeout(2000)
      .emitWithAck(LIVE_EVENTS.watchTournament, body) as Promise<WatchTournamentAck>;

  /** Messages reçus, dans l'ordre : Socket.io garde l'ordre d'émission pour un même client. */
  function record(client: Socket, event: string): unknown[][] {
    const received: unknown[][] = [];
    client.on(event, (...args: unknown[]) => received.push(args));
    return received;
  }

  const next = (client: Socket, event: string) =>
    new Promise<unknown[]>((resolve) => client.once(event, (...args: unknown[]) => resolve(args)));

  beforeAll(async () => {
    const env = validateEnv({
      DATABASE_URL:
        process.env['DATABASE_URL'] ?? 'postgresql://epickem:epickem@localhost:5432/epickem',
    });
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule.forRoot(env)],
    }).compile();
    app = moduleRef.createNestApplication({ logger: false });
    await app.listen(0);
    const { port } = app.getHttpServer().address() as AddressInfo;
    url = `http://localhost:${port}`;
    prisma = app.get(PrismaService);
    live = app.get(LiveGateway);

    for (const [name, status] of [
      ['open', 'IN_PROGRESS'],
      ['other', 'IN_PROGRESS'],
      ['draft', 'DRAFT'],
    ] as const) {
      const { id } = await prisma.tournament.create({
        data: { name: `Direct ${name} ${run}`, slug: slug(name), status },
      });
      ids[name] = id;
    }
  });

  afterEach(() => {
    for (const client of clients.splice(0)) client.disconnect();
  });

  afterAll(async () => {
    await prisma.tournament.deleteMany({ where: { slug: { endsWith: `-${run}` } } });
    await app.close();
  });

  it('suit un tournoi publié, et seulement lui', async () => {
    const [client, other] = [await connect(), await connect()];
    expect(await watch(client, slug('open'))).toEqual({ tournamentId: ids.open });
    expect(await watch(other, slug('other'))).toEqual({ tournamentId: ids.other });
    const received = record(other, LIVE_EVENTS.bracketUpdated);

    const update = next(client, LIVE_EVENTS.bracketUpdated);
    live.bracketUpdated(ids.open);
    expect(await update).toEqual([{ tournamentId: ids.open } satisfies TournamentLiveEvent]);

    // Émis après : s'il avait reçu le premier, il serait arrivé avant celui-ci.
    const otherUpdate = next(other, LIVE_EVENTS.bracketUpdated);
    live.bracketUpdated(ids.other);
    await otherUpdate;
    expect(received).toEqual([[{ tournamentId: ids.other }]]);
  });

  it('refuse un brouillon, un tournoi inconnu et un message mal formé', async () => {
    const client = await connect();
    const refused = { error: 'Tournoi introuvable' };
    expect(await watch(client, slug('draft'))).toEqual(refused);
    expect(await watch(client, 'inconnu-0')).toEqual(refused);
    expect(await watch(client, 42)).toEqual(refused);
    expect(await watch(client, 'x'.repeat(201))).toEqual(refused);

    // Toujours connecté et utilisable après un refus.
    expect(await watch(client, slug('open'))).toEqual({ tournamentId: ids.open });
  });

  it('annonce un nouveau classement au tournoi et aux classements généraux', async () => {
    const [spectator, ranking] = [await connect(), await connect()];
    await watch(spectator, slug('open'));
    expect(await ranking.timeout(2000).emitWithAck(LIVE_EVENTS.watchLeaderboards)).toBe(true);

    const tournament = next(spectator, LIVE_EVENTS.leaderboardUpdated);
    const general = next(ranking, LIVE_EVENTS.leaderboardUpdated);
    live.leaderboardUpdated(ids.open);
    expect(await tournament).toEqual([{ tournamentId: ids.open }]);
    // Sans identifiant : la salle générale n'apprend pas quels tournois existent.
    expect(await general).toEqual([]);
  });

  it('accepte le repli en long-polling (relais sans WebSocket du site en ligne)', async () => {
    const client = io(url, { transports: ['polling'], forceNew: true });
    clients.push(client);
    expect(await watch(client, slug('open'))).toEqual({ tournamentId: ids.open });
  });
});
