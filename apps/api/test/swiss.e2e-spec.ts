import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PublicMatch, PublicStage, StageMatches } from '@epickem/shared';
import { AppModule } from '../src/app.module';
import { validateEnv } from '../src/config/env';
import { PrismaService } from '../src/prisma/prisma.service';

// Ronde suisse (#29) jouée de bout en bout par l'API, sur une vraie base PostgreSQL.
const DOMAIN = 'suisse.e2e.test';
// Lettre propre au fichier : deux fichiers lancés dans la même milliseconde ne se mélangent pas.
const run = `s${Date.now().toString(36)}`;

describe('ronde suisse', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let token = '';
  let organizerId = '';
  let id = '';

  const http = () => request(app.getHttpServer());
  const auth = () => ({ Authorization: `Bearer ${token}` });
  const matches = async () =>
    (
      (await http().get(`/me/tournaments/${id}/stages/1/matches`).set(auth()).expect(200))
        .body as StageMatches
    ).matches;
  const nextRound = () => http().post(`/tournaments/${id}/next-round`).set(auth());
  const status = async () => (await prisma.tournament.findUniqueOrThrow({ where: { id } })).status;
  const ids = (match: PublicMatch) => match.slots.flatMap((slot) => slot.participantId ?? []);
  /** Joue les matchs à saisir de la ronde : la place 1 gagne. */
  async function playRound() {
    for (const match of await matches()) {
      if (match.status !== 'SCHEDULED') continue;
      await http()
        .put(`/tournaments/${id}/matches/${match.id}/result`)
        .set(auth())
        .send({ scores: [1, 0] })
        .expect(204);
    }
  }

  async function tournament(slug: string, rounds: number): Promise<string> {
    const created = await prisma.tournament.create({
      data: {
        name: `Suisse ${slug} ${run}`,
        slug: `${slug}-${run}`,
        status: 'REGISTRATION',
        organizerId,
        stages: {
          create: {
            order: 1,
            name: 'Ronde suisse',
            format: 'SWISS',
            settings: { bestOf: 1, seeding: 'MANUAL', rounds, tieBreaker: 'BUCHHOLZ' },
          },
        },
      },
    });
    for (let seed = 1; seed <= 5; seed++) {
      await prisma.participant.create({
        data: { tournamentId: created.id, displayName: `Joueur ${seed}`, seed },
      });
    }
    return created.id;
  }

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
        username: `sw_${run}`,
        password: 'mot de passe solide',
      })
      .expect(201);
    token = (res.body as { token: string }).token;
    organizerId = (res.body as { user: { id: string } }).user.id;
    id = await tournament('cinq', 3);
  });

  afterAll(async () => {
    await prisma.tournament.deleteMany({ where: { slug: { endsWith: `-${run}` } } });
    await prisma.user.deleteMany({ where: { email: { endsWith: `@${DOMAIN}` } } });
    await app.close();
  });

  it('refuse plus de rondes que d’adversaires possibles', async () => {
    const tooMany = await tournament('trop', 5);
    const res = await http().post(`/tournaments/${tooMany}/start`).set(auth()).expect(409);
    expect((res.body as { message: string }).message).toContain('adversaires possibles');
  });

  it('première ronde : 2 matchs et un exempt, qui gagne d’office', async () => {
    await http().post(`/tournaments/${id}/start`).set(auth()).expect(200);
    const all = await matches();
    expect(all).toHaveLength(3);
    const bye = all.find((match) => match.slots.some((slot) => slot.isBye));
    expect(bye).toMatchObject({ status: 'COMPLETED' });

    const stages = (await http().get(`/tournaments/cinq-${run}/stages`).expect(200))
      .body as PublicStage[];
    // 3 rondes de 2 matchs, exempts exclus.
    expect(stages[0]?.progress).toEqual({ played: 0, total: 6 });
    await nextRound().expect(409);
  });

  it('ronde par ronde : sans revanche, sans double exemption, puis la fin', async () => {
    await playRound();
    expect(await status()).toBe('IN_PROGRESS');
    await nextRound().expect(204);

    // La ronde 2 est tirée d'après la ronde 1 : celle-ci ne se corrige plus.
    const first = (await matches()).find((match) => match.round === 1 && ids(match).length === 2);
    await http()
      .put(`/tournaments/${id}/matches/${first?.id}/result`)
      .set(auth())
      .send({ scores: [0, 1] })
      .expect(409);

    await playRound();
    await nextRound().expect(204);
    await playRound();
    expect(await status()).toBe('COMPLETED');
    await nextRound().expect(409);

    const all = await matches();
    const pairs = all.map(ids).filter((pair) => pair.length === 2);
    expect(new Set(pairs.map((pair) => pair.sort().join('-'))).size).toBe(pairs.length);
    const byes = all.filter((match) => match.slots.some((slot) => slot.isBye)).map(ids);
    expect(byes).toHaveLength(3);
    expect(new Set(byes.flat()).size).toBe(3);

    const journal = await prisma.auditLog.findMany({
      where: { tournamentId: id, action: 'swiss.round_paired' },
    });
    expect(journal.map((row) => (row.after as { round: number }).round).sort()).toEqual([2, 3]);
  });
});
