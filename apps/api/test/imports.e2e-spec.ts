import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type {
  ApiError,
  ExternalTournamentSummary,
  PublicParticipant,
  PublicStage,
  StageMatches,
  TournamentSchedule,
  TournamentSummary,
} from '@epickem/shared';
import { AppModule } from '../src/app.module';
import { validateEnv } from '../src/config/env';
import { LiveGateway } from '../src/live/live.gateway';
import {
  type StartggFixtureOptions,
  startggFetch,
} from '../src/connectors/startgg/startgg.fixtures';
import { PrismaService } from '../src/prisma/prisma.service';

// Tests sur une vraie base PostgreSQL ; start.gg est simulé (aucun appel réseau, 03-B).
// L'épreuve, le jeu et les comptes créés ici sont propres à l'exécution et supprimés à la fin.
const DOMAIN = 'imports.e2e.test';
const run = Date.now().toString(36);
const eventId = Date.now();
const game = `Jeu importé ${run}`;
const url = `https://www.start.gg/tournament/coupe-de-test/event/simple-${eventId}`;

describe('import start.gg', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let token: string;
  const http = () => request(app.getHttpServer());
  const bearer = () => ({ Authorization: `Bearer ${token}` });
  const startgg = (options: StartggFixtureOptions = {}) =>
    vi.stubGlobal(
      'fetch',
      vi.fn(startggFetch({ eventId, game, tournamentName: `Coupe ${run}`, ...options })),
    );
  const importUrl = (body: object = { url }) => http().post('/imports').set(bearer()).send(body);

  /** Ce que l'import a écrit en base pour l'épreuve du test. */
  const stored = () =>
    prisma.tournament.findFirstOrThrow({
      where: { source: { connector: 'startgg', externalId: String(eventId) } },
      include: {
        source: true,
        participants: { orderBy: { seed: 'asc' } },
        stages: {
          include: {
            matches: {
              include: { participants: { orderBy: { slot: 'asc' } } },
              orderBy: { externalId: 'asc' },
            },
          },
        },
      },
    });

  beforeAll(async () => {
    const env = validateEnv({
      DATABASE_URL:
        process.env['DATABASE_URL'] ?? 'postgresql://epickem:epickem@localhost:5432/epickem',
      AUTH_RATE_LIMIT: '1000',
      STARTGG_API_KEY: 'jeton-de-test',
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
        email: `admin-${run}@${DOMAIN}`,
        username: `admin_${run}`,
        password: 'mot de passe solide',
      })
      .expect(201);
    ({ token } = res.body as { token: string });
  });

  afterEach(() => vi.unstubAllGlobals());

  afterAll(async () => {
    await prisma.tournament.deleteMany({
      where: { source: { connector: 'startgg', externalId: String(eventId) } },
    });
    await prisma.externalSource.deleteMany({
      where: { connector: 'startgg', externalId: String(eventId) },
    });
    await prisma.game.deleteMany({ where: { name: game } });
    await prisma.user.deleteMany({ where: { email: { endsWith: `@${DOMAIN}` } } });
    await app.close();
  });

  it('exige une connexion', async () => {
    await http().post('/imports').send({ url }).expect(401);
    await http().get('/imports/search').query({ q: 'coupe' }).expect(401);
  });

  it('refuse une adresse qui n’est pas celle d’un tournoi connu', async () => {
    startgg();
    const res = await importUrl({ url: 'https://example.com/tournoi' }).expect(400);
    expect((res.body as ApiError).issues?.[0]?.path).toBe('url');
    await importUrl({ url: 'pas une adresse' }).expect(400);
  });

  it('recherche un tournoi par son nom', async () => {
    startgg();
    const res = await http().get('/imports/search').query({ q: 'coupe' }).set(bearer()).expect(200);
    expect(res.body as ExternalTournamentSummary[]).toMatchObject([
      { connector: 'startgg', externalId: String(eventId), url, name: `Coupe ${run} — Simple` },
    ]);
  });

  it('importe phases, participants, matchs et arbre', async () => {
    startgg({ state: 'CREATED' });
    const res = await importUrl().expect(201);

    expect(res.body as TournamentSummary).toMatchObject({
      name: `Coupe ${run} — Simple`,
      status: 'REGISTRATION',
      visibility: 'PUBLIC',
      organizer: null,
      game: { name: game },
      participantCount: 4,
      source: { connector: 'startgg', url },
    });

    const tournament = await stored();
    expect(tournament.source).toMatchObject({ syncStatus: 'OK', lastError: null });
    expect(tournament.participants.map((row) => [row.displayName, row.seed])).toEqual([
      ['Joueur 1', 1],
      ['Joueur 2', 2],
      ['Joueur 3', 3],
      ['Joueur 4', 4],
    ]);
    expect(tournament.stages).toHaveLength(1);
    const [stage] = tournament.stages;
    expect(stage).toMatchObject({ order: 1, name: 'Arbre', format: 'DOUBLE_ELIMINATION' });

    const matches = stage?.matches ?? [];
    const byExternalId = (id: string) => matches.find((match) => match.externalId === id);
    expect(matches.map((match) => match.externalId)).toEqual([
      '101',
      '102',
      '103',
      '104',
      '105',
      '106',
    ]);
    // Arbre : le vainqueur du match 101 va en finale des vainqueurs, le perdant chez les perdants.
    expect(byExternalId('101')).toMatchObject({
      bracketSide: 'WINNERS',
      status: 'COMPLETED',
      winnerNextMatchId: byExternalId('103')?.id,
      loserNextMatchId: byExternalId('104')?.id,
    });
    const joueur1 = tournament.participants[0]?.id;
    expect(byExternalId('101')?.participants).toMatchObject([
      { slot: 1, participantId: joueur1, score: 2, isWinner: true },
      { slot: 2, score: 0, isWinner: false },
    ]);
    expect(byExternalId('106')?.participants).toMatchObject([
      { slot: 1, participantId: null },
      { slot: 2, participantId: null },
    ]);
  });

  it('est visible par son lien, avec le lien vers sa source', async () => {
    const { slug } = await stored();
    const res = await http().get(`/tournaments/${slug}`).expect(200);
    expect((res.body as TournamentSummary).source).toEqual({ connector: 'startgg', url });
  });

  it('expose son déroulé public : phases, matchs, participants et planning', async () => {
    const { slug } = await stored();
    const base = `/tournaments/${slug}`;

    const stages = (await http().get(`${base}/stages`).expect(200)).body as PublicStage[];
    expect(stages).toMatchObject([
      { order: 1, name: 'Arbre', format: 'DOUBLE_ELIMINATION', matchCount: 6, groups: [] },
    ]);

    const { matches, participants } = (await http().get(`${base}/stages/1/matches`).expect(200))
      .body as StageMatches;
    expect(matches).toHaveLength(6);
    expect(participants.map((item) => item.displayName).sort()).toEqual([
      'Joueur 1',
      'Joueur 2',
      'Joueur 3',
      'Joueur 4',
    ]);
    // Le premier match du tableau gagnant mène à la finale gagnants, son perdant chez les perdants.
    const first = matches.find((match) => match.bracketSide === 'WINNERS' && match.round === 1);
    const next = (id: string | null) => matches.find((match) => match.id === id);
    expect(first).toMatchObject({ position: 1, status: 'COMPLETED', bestOf: 3 });
    expect(next(first?.winnerNextMatchId ?? null)).toMatchObject({
      bracketSide: 'WINNERS',
      round: 2,
    });
    expect(next(first?.loserNextMatchId ?? null)).toMatchObject({
      bracketSide: 'LOSERS',
      round: 1,
    });
    expect(first?.slots).toMatchObject([
      { score: 2, isWinner: true, isBye: false },
      { score: 0, isWinner: false },
    ]);

    // Une poule qui n'existe pas : aucun match, pas d'erreur.
    const none = (await http().get(`${base}/stages/1/matches`).query({ group: 'Z' }).expect(200))
      .body as StageMatches;
    expect(none).toEqual({ matches: [], participants: [] });

    const all = (await http().get(`${base}/participants`).expect(200)).body as PublicParticipant[];
    expect(all.map((item) => item.seed)).toEqual([1, 2, 3, 4]);

    const schedule = (await http().get(`${base}/schedule`).expect(200)).body as TournamentSchedule;
    expect(schedule.live).toHaveLength(1);
    expect(schedule.live[0]?.stage).toEqual({
      order: 1,
      name: 'Arbre',
      format: 'DOUBLE_ELIMINATION',
    });
    // Seuls les matchs à venir dont les deux adversaires sont connus figurent au planning.
    expect(schedule.upcoming).toHaveLength(1);
    expect(schedule.recent).toHaveLength(2);
    expect(schedule.participants).toHaveLength(4);
  });

  it('ne montre pas le déroulé d’un tournoi inconnu', async () => {
    await http().get('/tournaments/inconnu-0/stages').expect(404);
    await http().get('/tournaments/inconnu-0/stages/1/matches').expect(404);
    await http().get('/tournaments/inconnu-0/participants').expect(404);
    await http().get('/tournaments/inconnu-0/schedule').expect(404);
    const { slug } = await stored();
    await http().get(`/tournaments/${slug}/stages/abc/matches`).expect(400);
  });

  it('met à jour le même tournoi au second import, sans doublon', async () => {
    const before = await stored();
    startgg({ firstScore: 1, state: 'CREATED' });
    await importUrl().expect(201);
    const after = await stored();

    expect(after.id).toBe(before.id);
    expect(after.slug).toBe(before.slug);
    expect(after.participants.map((row) => row.id)).toEqual(
      before.participants.map((row) => row.id),
    );
    const ids = (tournament: typeof after) =>
      tournament.stages[0]?.matches.map((match) => match.id);
    expect(ids(after)).toEqual(ids(before));
    expect(await prisma.externalSource.count({ where: { externalId: String(eventId) } })).toBe(1);
    // La correction de score faite à la source est reprise.
    expect(after.stages[0]?.matches[0]?.participants[0]?.score).toBe(1);
  });

  it('prévient les spectateurs après une synchronisation réussie, et seulement alors', async () => {
    const bracketUpdated = vi.spyOn(app.get(LiveGateway), 'bracketUpdated');
    try {
      startgg();
      await importUrl().expect(201);
      expect(bracketUpdated).toHaveBeenCalledExactlyOnceWith((await stored()).id);

      bracketUpdated.mockClear();
      vi.stubGlobal(
        'fetch',
        vi.fn(() => Promise.resolve(Response.json({ errors: [{ message: 'boom' }] }))),
      );
      await importUrl().expect(502);
      expect(bracketUpdated).not.toHaveBeenCalled();
    } finally {
      bracketUpdated.mockRestore();
    }
  });

  it('est en lecture seule : ni inscription ni modification', async () => {
    const { id } = await stored();
    const res = await http().post(`/tournaments/${id}/registrations`).set(bearer()).send({});
    expect(res.status).toBe(409);
    expect((res.body as ApiError).message).toContain('importé');

    await http().put(`/tournaments/${id}`).set(bearer()).send({ name: 'Piraté' }).expect(403);
    await http().post(`/tournaments/${id}/publish`).set(bearer()).expect(403);
  });

  it('garde les données et note la panne quand start.gg ne répond plus', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn((input: unknown, init?: RequestInit) =>
        // La résolution de l'adresse passe, la récupération du tournoi échoue.
        String(init?.body).includes('query EventRef')
          ? startggFetch({ eventId })(input, init)
          : Promise.resolve(Response.json({ errors: [{ message: 'boom' }] })),
      ),
    );
    await importUrl().expect(502);

    const tournament = await stored();
    expect(tournament.source).toMatchObject({ syncStatus: 'FAILED' });
    expect(tournament.source?.lastError).toBeTruthy();
    expect(tournament.participants).toHaveLength(4);
    expect(tournament.stages[0]?.matches).toHaveLength(6);
  });
});
