import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiError, PublicStage, StageMatches, TournamentDetail } from '@epickem/shared';
import { AppModule } from '../src/app.module';
import { validateEnv } from '../src/config/env';
import type { Prisma } from '../src/generated/prisma/client';
import { LiveGateway } from '../src/live/live.gateway';
import { PrismaService } from '../src/prisma/prisma.service';

// Tests sur une vraie base PostgreSQL : lancement d'un tournoi interne et saisie des résultats.
const DOMAIN = 'matches.e2e.test';
// Lettre propre au fichier : deux fichiers lancés dans la même milliseconde ne se mélangent pas.
const run = `m${Date.now().toString(36)}`;
const PASSWORD = 'mot de passe solide';

describe('lancement et résultats', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let bracketUpdated: ReturnType<typeof vi.spyOn>;
  const tokens = { organizer: '', other: '' };
  const ids = { main: '', solo: '', pools: '' };
  /** Participants du tournoi principal, par tête de série. */
  const seeds = new Map<number, string>();
  const spectators: string[] = [];

  const http = () => request(app.getHttpServer());
  const as = (who: keyof typeof tokens) => ({ Authorization: `Bearer ${tokens[who]}` });

  const matches = async () =>
    (
      (
        await http()
          .get(`/me/tournaments/${ids.main}/stages/1/matches`)
          .set(as('organizer'))
          .expect(200)
      ).body as StageMatches
    ).matches;
  const matchAt = async (round: number, position: number) => {
    const found = (await matches()).find((m) => m.round === round && m.position === position);
    if (!found) throw new Error(`Match ${round}.${position} absent`);
    return found;
  };
  const report = (matchId: string, scores: [number, number]) =>
    http()
      .put(`/tournaments/${ids.main}/matches/${matchId}/result`)
      .set(as('organizer'))
      .send({ scores });
  /** Avancement de la phase tel que la page publique l'affiche. */
  const progress = async () =>
    (
      (await http().get(`/tournaments/principal-${run}/stages`).expect(200)).body as PublicStage[]
    )[0]?.progress;
  const seedOf = (participantId: string | null) =>
    [...seeds].find(([, id]) => id === participantId)?.[0] ?? null;
  const players = async (round: number, position: number) =>
    (await matchAt(round, position)).slots.map((slot) => seedOf(slot.participantId));

  async function register(name: string): Promise<{ token: string; id: string }> {
    const res = await http()
      .post('/auth/register')
      .set('x-session-transport', 'bearer')
      .send({ email: `${name}-${run}@${DOMAIN}`, username: `m_${name}_${run}`, password: PASSWORD })
      .expect(201);
    const body = res.body as { token: string; user: { id: string } };
    return { token: body.token, id: body.user.id };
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
    bracketUpdated = vi.spyOn(app.get(LiveGateway), 'bracketUpdated');

    const organizer = await register('orga');
    tokens.organizer = organizer.token;
    tokens.other = (await register('autre')).token;

    const tournament = async (
      name: string,
      stage: Pick<Prisma.StageCreateWithoutTournamentInput, 'format' | 'settings'>,
      entrants: number,
    ) => {
      const created = await prisma.tournament.create({
        data: {
          name: `${name} ${run}`,
          slug: `${name}-${run}`,
          status: 'REGISTRATION',
          organizerId: organizer.id,
          stages: { create: { order: 1, name: 'Phase finale', ...stage } },
        },
      });
      for (let seed = 1; seed <= entrants; seed++) {
        const participant = await prisma.participant.create({
          data: { tournamentId: created.id, displayName: `Joueur ${seed}`, seed },
        });
        if (name === 'principal') seeds.set(seed, participant.id);
      }
      return created.id;
    };
    const elimination = {
      format: 'SINGLE_ELIMINATION',
      settings: { bestOf: 3, seeding: 'MANUAL', thirdPlaceMatch: true },
    } as const;
    ids.main = await tournament('principal', elimination, 5);
    ids.solo = await tournament('seul', elimination, 1);
    // Réglage pas encore lancé par le moteur : des poules qui qualifient (#31).
    ids.pools = await tournament(
      'poules',
      {
        format: 'ROUND_ROBIN',
        settings: { bestOf: 1, seeding: 'MANUAL', groupCount: 1, qualifiers: 2 },
      },
      4,
    );

    for (const name of ['p1', 'p2', 'p3']) {
      const user = await prisma.user.create({
        data: {
          email: `${name}-${run}@${DOMAIN}`,
          username: `m_${name}_${run}`,
          displayName: name,
          passwordHash: 'inutilisé',
        },
      });
      spectators.push(user.id);
    }
  });

  // Accolades : une fonction renvoyée par beforeEach serait appelée après le test.
  beforeEach(() => {
    bracketUpdated.mockClear();
  });

  afterAll(async () => {
    await prisma.tournament.deleteMany({ where: { slug: { endsWith: `-${run}` } } });
    await prisma.user.deleteMany({ where: { email: { endsWith: `@${DOMAIN}` } } });
    await app.close();
  });

  it('réserve le lancement à l’organisateur', async () => {
    await http().post(`/tournaments/${ids.main}/start`).expect(401);
    await http().post(`/tournaments/${ids.main}/start`).set(as('other')).expect(403);
    await http()
      .post('/tournaments/00000000-0000-4000-8000-000000000000/start')
      .set(as('organizer'))
      .expect(404);
    expect(bracketUpdated).not.toHaveBeenCalled();
  });

  it('refuse un tournoi sans adversaire ou dont le format n’est pas prêt', async () => {
    const solo = await http()
      .post(`/tournaments/${ids.solo}/start`)
      .set(as('organizer'))
      .expect(409);
    expect((solo.body as ApiError).message).toContain('au moins 2 participants');
    const pools = await http()
      .post(`/tournaments/${ids.pools}/start`)
      .set(as('organizer'))
      .expect(409);
    expect((pools.body as ApiError).message).toContain('pas encore');
  });

  it('génère l’arbre : exempts qualifiés d’office, petite finale, inscriptions closes', async () => {
    const res = await http()
      .post(`/tournaments/${ids.main}/start`)
      .set(as('organizer'))
      .expect(200);
    expect((res.body as TournamentDetail).status).toBe('IN_PROGRESS');
    expect(bracketUpdated).toHaveBeenCalledExactlyOnceWith(ids.main);

    const all = await matches();
    // 5 joueurs : arbre de 8, 3 exempts pour les 3 premières têtes de série.
    expect(all.map((m) => `${m.round}.${m.position}`)).toEqual([
      '1.1',
      '1.2',
      '1.3',
      '1.4',
      '2.1',
      '2.2',
      '3.1',
      '3.2',
    ]);
    expect(await players(1, 1)).toEqual([1, null]);
    expect((await matchAt(1, 1)).slots[1]?.isBye).toBe(true);
    expect((await matchAt(1, 1)).status).toBe('COMPLETED');
    expect(await players(1, 2)).toEqual([4, 5]);
    expect(await players(2, 1)).toEqual([1, null]);
    expect(await players(2, 2)).toEqual([2, 3]);
    expect((await matchAt(3, 2)).bestOf).toBe(3);

    // Les exempts ne sont pas des résultats à annoncer, ni des matchs à jouer.
    const schedule = await http().get(`/tournaments/principal-${run}/schedule`).expect(200);
    expect(schedule.body).toMatchObject({ recent: [] });
    expect(await progress()).toEqual({ played: 0, total: 5 });

    await http().post(`/tournaments/${ids.main}/start`).set(as('organizer')).expect(409);
    const update = await prisma.stage.findFirstOrThrow({ where: { tournamentId: ids.main } });
    expect(update.status).toBe('IN_PROGRESS');
  });

  it('refuse un score impossible, un exempt et un match incomplet', async () => {
    const quarter = await matchAt(1, 2);
    for (const scores of [
      [2, 2],
      [1, 0],
      [3, 1],
    ] as [number, number][]) {
      const res = await report(quarter.id, scores).expect(400);
      expect((res.body as ApiError).issues?.[0]?.path).toBe('scores');
    }
    await report(quarter.id, [-1, 2]).expect(400);
    await report((await matchAt(1, 1)).id, [2, 0]).expect(409);
    const final = await report((await matchAt(3, 1)).id, [2, 0]).expect(409);
    expect((final.body as ApiError).message).toContain('attend encore');
    await report(quarter.id, [2, 0]).set(as('other')).expect(403);
    expect(bracketUpdated).not.toHaveBeenCalled();
  });

  it('fait avancer le vainqueur et résout les pronostics, correction comprise', async () => {
    const quarter = await matchAt(1, 2);
    const stage = await prisma.stage.findFirstOrThrow({ where: { tournamentId: ids.main } });
    const [p1, p2, p3] = spectators as [string, string, string];
    // Écrits directement : leur saisie relève de #18.
    const predict = (userId: string, winner: number, score?: [number, number]) =>
      prisma.prediction.create({
        data: {
          userId,
          matchId: quarter.id,
          stageId: stage.id,
          predictedWinnerId: seeds.get(winner) ?? null,
          predictedScore: score && {
            [seeds.get(4) as string]: score[0],
            [seeds.get(5) as string]: score[1],
          },
        },
      });
    await predict(p1, 4);
    await predict(p2, 4, [2, 0]);
    await predict(p3, 5);
    const statuses = async () =>
      Object.fromEntries(
        (await prisma.prediction.findMany({ where: { matchId: quarter.id } })).map((row) => [
          row.userId,
          row.status,
        ]),
      );

    await report(quarter.id, [2, 1]).expect(204);
    expect(bracketUpdated).toHaveBeenCalledExactlyOnceWith(ids.main);
    expect(await players(2, 1)).toEqual([1, 4]);
    expect(await statuses()).toEqual({ [p1]: 'CORRECT', [p2]: 'PARTIAL', [p3]: 'WRONG' });

    // Erreur de saisie corrigée : le qualifié change, les pronostics aussi.
    await report(quarter.id, [1, 2]).expect(204);
    expect(await players(2, 1)).toEqual([1, 5]);
    expect((await matchAt(1, 2)).slots.map((slot) => [slot.score, slot.isWinner])).toEqual([
      [1, false],
      [2, true],
    ]);
    expect(await statuses()).toEqual({ [p1]: 'WRONG', [p2]: 'WRONG', [p3]: 'CORRECT' });
  });

  it('bloque une correction une fois le match suivant joué', async () => {
    await report((await matchAt(2, 1)).id, [2, 0]).expect(204);
    const res = await report((await matchAt(1, 2)).id, [2, 1]).expect(409);
    expect((res.body as ApiError).message).toContain('#40');
  });

  it('envoie les perdants des demies en petite finale, puis termine le tournoi', async () => {
    await report((await matchAt(2, 2)).id, [1, 2]).expect(204);
    expect(await players(3, 1)).toEqual([1, 3]);
    expect(await players(3, 2)).toEqual([5, 2]);

    await report((await matchAt(3, 1)).id, [2, 1]).expect(204);
    const status = async () =>
      (await prisma.tournament.findUniqueOrThrow({ where: { id: ids.main } })).status;
    expect(await status()).toBe('IN_PROGRESS');

    await report((await matchAt(3, 2)).id, [0, 2]).expect(204);
    expect(await status()).toBe('COMPLETED');
    const stage = await prisma.stage.findFirstOrThrow({ where: { tournamentId: ids.main } });
    expect(stage.status).toBe('COMPLETED');
    expect(await progress()).toEqual({ played: 5, total: 5 });

    // La finale se corrige encore : aucun match ne la suit.
    await report((await matchAt(3, 1)).id, [0, 2]).expect(204);
    expect(await status()).toBe('COMPLETED');
  });

  it('réserve la liste des matchs à l’organisateur', async () => {
    await http().get(`/me/tournaments/${ids.main}/stages/1/matches`).set(as('other')).expect(403);
    await http().get(`/me/tournaments/${ids.main}/stages/1/matches`).expect(401);
  });
});
