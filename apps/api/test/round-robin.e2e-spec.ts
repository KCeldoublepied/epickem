import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PublicStage, StageMatches } from '@epickem/shared';
import { AppModule } from '../src/app.module';
import { validateEnv } from '../src/config/env';
import { PrismaService } from '../src/prisma/prisma.service';

// Poules (#28) lancées et jouées par l'API, sur une vraie base PostgreSQL.
const DOMAIN = 'poules.e2e.test';
// Lettre propre au fichier : deux fichiers lancés dans la même milliseconde ne se mélangent pas.
const run = `p${Date.now().toString(36)}`;

describe('poules', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let token = '';
  let tournamentId = '';

  const http = () => request(app.getHttpServer());
  const auth = () => ({ Authorization: `Bearer ${token}` });
  const matches = async () =>
    (
      (await http().get(`/me/tournaments/${tournamentId}/stages/1/matches`).set(auth()).expect(200))
        .body as StageMatches
    ).matches;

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
        username: `rr_${run}`,
        password: 'mot de passe solide',
      })
      .expect(201);
    token = (res.body as { token: string }).token;

    const tournament = await prisma.tournament.create({
      data: {
        name: `Poules ${run}`,
        slug: `poules-${run}`,
        status: 'REGISTRATION',
        organizerId: (res.body as { user: { id: string } }).user.id,
        stages: {
          create: {
            order: 1,
            name: 'Poules',
            format: 'ROUND_ROBIN',
            settings: {
              bestOf: 1,
              seeding: 'MANUAL',
              groupCount: 2,
              legs: 1,
              pointsWin: 2,
              pointsDraw: 1,
              pointsLoss: 0,
              tieBreaker: 'HEAD_TO_HEAD',
            },
          },
        },
      },
    });
    tournamentId = tournament.id;
    for (let seed = 1; seed <= 7; seed++) {
      await prisma.participant.create({
        data: { tournamentId, displayName: `Équipe ${seed}`, seed },
      });
    }
  });

  afterAll(async () => {
    await prisma.tournament.deleteMany({ where: { slug: `poules-${run}` } });
    await prisma.user.deleteMany({ where: { email: { endsWith: `@${DOMAIN}` } } });
    await app.close();
  });

  it('génère deux poules en serpentin, chacun contre tous dans la sienne', async () => {
    await http().post(`/tournaments/${tournamentId}/start`).set(auth()).expect(200);
    const all = await matches();
    // 7 équipes en serpentin : A = 1, 4, 5 et B = 2, 3, 6, 7, soit 3 + 6 matchs.
    expect(all.filter((match) => match.groupLabel === 'A')).toHaveLength(3);
    expect(all.filter((match) => match.groupLabel === 'B')).toHaveLength(6);
    expect(all.every((match) => match.slots.every((slot) => slot.participantId))).toBe(true);

    const stages = (await http().get(`/tournaments/poules-${run}/stages`).expect(200))
      .body as PublicStage[];
    expect(stages[0]).toMatchObject({
      groups: ['A', 'B'],
      progress: { played: 0, total: 9 },
      table: { points: { win: 2, draw: 1, loss: 0 }, tieBreaker: 'HEAD_TO_HEAD' },
    });
  });

  it('se joue jusqu’au bout, sans match suivant, et termine le tournoi', async () => {
    for (const match of await matches()) {
      await http()
        .put(`/tournaments/${tournamentId}/matches/${match.id}/result`)
        .set(auth())
        .send({ scores: [1, 0] })
        .expect(204);
    }
    expect(
      (await prisma.tournament.findUniqueOrThrow({ where: { id: tournamentId } })).status,
    ).toBe('COMPLETED');
    const [entry] = await prisma.auditLog.findMany({
      where: { tournamentId, action: 'match.result_recorded' },
      take: 1,
    });
    expect((entry?.after as { round: string }).round).toMatch(/^Poule [AB] · Tour \d$/);
  });
});
