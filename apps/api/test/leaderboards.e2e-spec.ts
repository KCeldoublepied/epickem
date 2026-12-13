import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Leaderboard, SeasonSummary } from '@epickem/shared';
import { AppModule } from '../src/app.module';
import { validateEnv } from '../src/config/env';
import type { Prisma } from '../src/generated/prisma/client';
import { PrismaService } from '../src/prisma/prisma.service';

// Tests sur une vraie base PostgreSQL. Les points sont écrits directement : leur calcul relève
// du barème (#19), ces tests ne portent que sur leur classement (#20).
const DOMAIN = 'leaderboards.e2e.test';
// Lettre propre au fichier : deux fichiers lancés dans la même milliseconde ne se mélangent pas.
const run = `l${Date.now().toString(36)}`;

describe('classements des pronostiqueurs', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let token: string;
  const http = () => request(app.getHttpServer());
  const bearer = () => ({ Authorization: `Bearer ${token}` });

  const users: Record<'alice' | 'bob' | 'chloe' | 'david' | 'viewer', string> = {
    alice: '',
    bob: '',
    chloe: '',
    david: '',
    viewer: '',
  };
  const seasonId = randomUUID();
  const slug = (name: string) => `${name}-${run}`;

  /** Classement réduit aux comptes de ce test : la base peut en contenir d'autres. */
  const ours = ({ entries }: Leaderboard) =>
    entries
      .filter((entry) => Object.values(users).includes(entry.userId))
      .map(({ displayName, points }) => [displayName.replace(` ${run}`, ''), points]);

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
        email: `viewer-${run}@${DOMAIN}`,
        username: `lb_viewer_${run}`,
        displayName: `Viewer ${run}`,
        password: 'mot de passe solide',
      })
      .expect(201);
    ({ token } = res.body as { token: string });
    users.viewer = (res.body as { user: { id: string } }).user.id;

    for (const [key, name] of [
      ['alice', 'Alice'],
      ['bob', 'Bob'],
      ['chloe', 'Chloé'],
      ['david', 'David'],
    ] as const) {
      const user = await prisma.user.create({
        data: {
          email: `${key}-${run}@${DOMAIN}`,
          // Préfixe propre à ce fichier : auth.e2e crée aussi des alice_<run>, en parallèle.
          username: `lb_${key}_${run}`,
          displayName: `${name} ${run}`,
          passwordHash: 'inutilisé',
        },
      });
      users[key] = user.id;
    }

    await prisma.season.create({
      data: {
        id: seasonId,
        name: `Saison ${run}`,
        startsAt: new Date('2026-09-01T00:00:00Z'),
        endsAt: new Date('2027-06-30T00:00:00Z'),
      },
    });

    const tournament = (name: string, data: Partial<Prisma.TournamentUncheckedCreateInput>) =>
      prisma.tournament.create({
        data: { name: `${name} ${run}`, slug: slug(name), status: 'IN_PROGRESS', ...data },
      });
    const points = (tournamentId: string, rows: [keyof typeof users, number, Date?][]) =>
      prisma.pointsEntry.createMany({
        data: rows.map(([user, value, supersededAt]) => ({
          userId: users[user],
          tournamentId,
          reason: 'PREDICTION',
          points: value,
          supersededAt: supersededAt ?? null,
        })),
      });

    const open = await tournament('ouvert', {});
    await points(open.id, [
      ['alice', 10],
      ['bob', 5],
      ['bob', 2],
      ['chloe', 7],
      ['david', 3],
      // Remplacée par une correction (ADR-0009) : elle ne compte plus.
      ['david', 50, new Date()],
      ['viewer', 1],
    ]);
    const finished = await tournament('saison', { status: 'COMPLETED', seasonId });
    await points(finished.id, [
      ['alice', 4],
      ['bob', 20],
    ]);
    const unlisted = await tournament('cache', { visibility: 'UNLISTED', seasonId });
    await points(unlisted.id, [['chloe', 100]]);
    const hidden = await tournament('prive', { visibility: 'PRIVATE' });
    await points(hidden.id, [['david', 100]]);
    const draft = await tournament('brouillon', { status: 'DRAFT' });
    await points(draft.id, [['david', 100]]);
  });

  afterAll(async () => {
    await prisma.tournament.deleteMany({ where: { slug: { endsWith: `-${run}` } } });
    await prisma.season.deleteMany({ where: { id: seasonId } });
    await prisma.user.deleteMany({ where: { email: { endsWith: `@${DOMAIN}` } } });
    await app.close();
  });

  it('classe un tournoi : rang partagé à égalité, corrections exclues', async () => {
    const res = await http()
      .get(`/tournaments/${slug('ouvert')}/leaderboard`)
      .expect(200);
    const board = res.body as Leaderboard;
    expect(
      board.entries.map(({ rank, displayName, points }) => [rank, displayName, points]),
    ).toEqual([
      [1, `Alice ${run}`, 10],
      [2, `Bob ${run}`, 7],
      [2, `Chloé ${run}`, 7],
      [4, `David ${run}`, 3],
      [5, `Viewer ${run}`, 1],
    ]);
    expect(board.total).toBe(5);
    expect(board.me).toBeNull();
    expect(board.entries[0]).toEqual({
      rank: 1,
      userId: users.alice,
      username: `lb_alice_${run}`,
      displayName: `Alice ${run}`,
      points: 10,
    });
  });

  it('donne sa place au compte connecté, et pagine sans changer les rangs', async () => {
    const res = await http()
      .get(`/tournaments/${slug('ouvert')}/leaderboard`)
      .query({ limit: 2, offset: 1 })
      .set(bearer())
      .expect(200);
    const board = res.body as Leaderboard;
    expect(board.entries.map(({ rank, points }) => [rank, points])).toEqual([
      [2, 7],
      [2, 7],
    ]);
    expect(board.total).toBe(5);
    expect(board.me).toMatchObject({ rank: 5, userId: users.viewer, points: 1 });
  });

  it('suit les règles d’accès de la page publique', async () => {
    const unlisted = await http()
      .get(`/tournaments/${slug('cache')}/leaderboard`)
      .expect(200);
    expect(ours(unlisted.body as Leaderboard)).toEqual([['Chloé', 100]]);
    await http()
      .get(`/tournaments/${slug('prive')}/leaderboard`)
      .expect(404);
    await http()
      .get(`/tournaments/${slug('brouillon')}/leaderboard`)
      .expect(404);
    await http().get('/tournaments/inconnu-0/leaderboard').expect(404);
  });

  it('classement général : tournois de la liste publique seulement', async () => {
    const res = await http().get('/leaderboards').query({ limit: 100 }).set(bearer()).expect(200);
    const board = res.body as Leaderboard;
    expect(ours(board)).toEqual([
      ['Bob', 27],
      ['Alice', 14],
      ['Chloé', 7],
      ['David', 3],
      ['Viewer', 1],
    ]);
    expect(board.me).toMatchObject({ userId: users.viewer, points: 1 });
  });

  it('classement d’une saison', async () => {
    const res = await http().get('/leaderboards').query({ season: seasonId }).expect(200);
    const board = res.body as Leaderboard;
    expect(board.entries.map(({ rank, userId, points }) => [rank, userId, points])).toEqual([
      [1, users.bob, 20],
      [2, users.alice, 4],
    ]);
    expect(board.total).toBe(2);

    const seasons = (await http().get('/seasons').expect(200)).body as SeasonSummary[];
    expect(seasons).toContainEqual({
      id: seasonId,
      name: `Saison ${run}`,
      startsAt: '2026-09-01T00:00:00.000Z',
      endsAt: '2027-06-30T00:00:00.000Z',
    });
  });

  it('refuse une saison inconnue et des paramètres invalides', async () => {
    await http().get('/leaderboards').query({ season: randomUUID() }).expect(404);
    await http().get('/leaderboards').query({ season: 'abc' }).expect(400);
    await http().get('/leaderboards').query({ limit: 0 }).expect(400);
    await http()
      .get(`/tournaments/${slug('ouvert')}/leaderboard`)
      .query({ offset: -1 })
      .expect(400);
  });
});
