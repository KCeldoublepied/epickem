import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PublicMatch, PublicStage, StageMatches } from '@epickem/shared';
import { AppModule } from '../src/app.module';
import { validateEnv } from '../src/config/env';
import { PrismaService } from '../src/prisma/prisma.service';

// FFA (#30) joué de bout en bout par l'API, sur une vraie base PostgreSQL.
const DOMAIN = 'ffa.e2e.test';
// Lettre propre au fichier : deux fichiers lancés dans la même milliseconde ne se mélangent pas.
const run = `f${Date.now().toString(36)}`;

describe('FFA', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let token = '';
  let id = '';

  const http = () => request(app.getHttpServer());
  const auth = () => ({ Authorization: `Bearer ${token}` });
  const matches = async () =>
    (
      (await http().get(`/me/tournaments/${id}/stages/1/matches`).set(auth()).expect(200))
        .body as StageMatches
    ).matches;
  const ids = (match: PublicMatch) => match.slots.map((slot) => slot.participantId as string);
  /** Classement d'une partie : dans l'ordre des places, 1 kill de moins à chaque place. */
  const rank = (match: PublicMatch, order = ids(match)) =>
    http()
      .put(`/tournaments/${id}/matches/${match.id}/ranking`)
      .set(auth())
      .send({
        ranking: order.map((participantId, index) => ({
          participantId,
          placement: index + 1,
          kills: order.length - index,
        })),
      });

  beforeAll(async () => {
    const env = validateEnv({
      DATABASE_URL:
        process.env['DATABASE_URL'] ?? 'postgresql://epickem:epickem@localhost:5432/epickem',
      AUTH_RATE_LIMIT: '1000',
    });
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule.forRoot(env)],
    }).compile();
    app = moduleRef.createNestApplication({ logger: false });
    await app.init();
    prisma = app.get(PrismaService);
    const res = await http()
      .post('/auth/register')
      .set('x-session-transport', 'bearer')
      .send({
        email: `orga-${run}@${DOMAIN}`,
        username: `ffa_${run}`,
        password: 'mot de passe solide',
      })
      .expect(201);
    token = (res.body as { token: string }).token;
    const created = await prisma.tournament.create({
      data: {
        name: `FFA ${run}`,
        slug: `ffa-${run}`,
        status: 'REGISTRATION',
        organizerId: (res.body as { user: { id: string } }).user.id,
        stages: {
          create: {
            order: 1,
            name: 'Lobbies',
            format: 'FREE_FOR_ALL',
            settings: {
              seeding: 'MANUAL',
              lobbySize: 3,
              rounds: 2,
              pointsPerKill: 1,
              placementPoints: [10, 5, 2],
            },
          },
        },
      },
    });
    id = created.id;
    for (let seed = 1; seed <= 6; seed++) {
      await prisma.participant.create({
        data: { tournamentId: id, displayName: `Joueur ${seed}`, seed },
      });
    }
  });

  afterAll(async () => {
    await prisma.tournament.deleteMany({ where: { slug: { endsWith: `-${run}` } } });
    await prisma.user.deleteMany({ where: { email: { endsWith: `@${DOMAIN}` } } });
    await app.close();
  });

  it('lancement : 2 lobbies de 3, 2 parties chacun', async () => {
    await http().post(`/tournaments/${id}/start`).set(auth()).expect(200);
    const all = await matches();
    expect(all.map((match) => [match.groupLabel, match.round, match.slots.length])).toEqual(
      expect.arrayContaining([
        ['A', 1, 3],
        ['B', 1, 3],
        ['A', 2, 3],
        ['B', 2, 3],
      ]),
    );
    expect(all).toHaveLength(4);
    const stages = (await http().get(`/tournaments/ffa-${run}/stages`).expect(200))
      .body as PublicStage[];
    expect(stages[0]?.progress).toEqual({ played: 0, total: 4 });
  });

  it('refuse un classement incomplet ou un score de duel', async () => {
    const [match] = await matches();
    if (!match) throw new Error('aucune partie');
    await rank(match, ids(match).slice(0, 2)).expect(400);
    await rank(match, [ids(match)[0]!, ids(match)[0]!, ids(match)[1]!]).expect(400);
    await http()
      .put(`/tournaments/${id}/matches/${match.id}/result`)
      .set(auth())
      .send({ scores: [1, 0] })
      .expect(409);
  });

  it('calcule les points de chaque place, corrige, puis termine le tournoi', async () => {
    const [first, ...others] = await matches();
    if (!first) throw new Error('aucune partie');
    await rank(first).expect(204);
    let saved = (await matches()).find((match) => match.id === first.id);
    // 1re : 10 + 3 kills ; 2e : 5 + 2 ; 3e : 2 + 1.
    expect(
      saved?.slots.map((slot) => [slot.placement, slot.score, slot.points, slot.isWinner]),
    ).toEqual([
      [1, 3, 13, true],
      [2, 2, 7, false],
      [3, 1, 3, false],
    ]);

    // Les parties sont indépendantes : une correction est toujours possible.
    await rank(first, [...ids(first)].reverse()).expect(204);
    saved = (await matches()).find((match) => match.id === first.id);
    expect(saved?.slots.map((slot) => slot.placement)).toEqual([3, 2, 1]);

    for (const match of others) await rank(match).expect(204);
    const { status } = await prisma.tournament.findUniqueOrThrow({ where: { id } });
    expect(status).toBe('COMPLETED');

    const journal = await prisma.auditLog.findMany({
      where: { tournamentId: id, action: 'match.ranking_recorded' },
      orderBy: { createdAt: 'asc' },
    });
    expect(journal).toHaveLength(5);
    expect(journal[1]?.before).toMatchObject({
      ranking: ['Joueur 1', expect.any(String), expect.any(String)],
    });
  });
});
