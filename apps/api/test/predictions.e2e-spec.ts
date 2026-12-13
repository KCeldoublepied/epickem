import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type {
  ApiError,
  MatchCrowdPredictions,
  MatchPredictions,
  PublicMatch,
  StageMatches,
  TournamentPredictions,
} from '@epickem/shared';
import { AppModule } from '../src/app.module';
import { validateEnv } from '../src/config/env';
import { PrismaService } from '../src/prisma/prisma.service';

// Pronostics match par match (#18), sur une vraie base PostgreSQL.
const DOMAIN = 'pronostics.e2e.test';
// Lettre propre au fichier : deux fichiers lancés dans la même milliseconde ne se mélangent pas.
const run = `r${Date.now().toString(36)}`;
const slug = `prono-${run}`;

describe('pronostics', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const tokens = { organizer: '', alice: '', bob: '', carol: '' };
  let id = '';
  /** Demi-finales, et la finale dont les participants ne sont pas encore connus. */
  let semi1: PublicMatch;
  let semi2: PublicMatch;
  let final: PublicMatch;

  const http = () => request(app.getHttpServer());
  const as = (who: keyof typeof tokens) => ({ Authorization: `Bearer ${tokens[who]}` });
  const players = (match: PublicMatch) => match.slots.map((slot) => slot.participantId as string);
  const predict = (who: keyof typeof tokens, match: PublicMatch, body: object) =>
    http().put(`/matches/${match.id}/prediction`).set(as(who)).send(body);
  const overview = async (who?: keyof typeof tokens) => {
    const req = http().get(`/tournaments/${slug}/predictions`);
    return (await (who ? req.set(as(who)) : req).expect(200)).body as TournamentPredictions;
  };
  const stateOf = async (match: PublicMatch, who?: keyof typeof tokens) =>
    (await overview(who)).matches.find((item) => item.matchId === match.id);

  async function register(name: keyof typeof tokens) {
    const res = await http()
      .post('/auth/register')
      .set('x-session-transport', 'bearer')
      .send({
        email: `${name}-${run}@${DOMAIN}`,
        username: `${name.slice(0, 5)}_${run}`,
        displayName: name,
        password: 'mot de passe solide',
      })
      .expect(201);
    tokens[name] = (res.body as { token: string }).token;
    return (res.body as { user: { id: string } }).user.id;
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

    const organizerId = await register('organizer');
    await register('alice');
    await register('bob');
    await register('carol');
    const created = await prisma.tournament.create({
      data: {
        name: `Pronostics ${run}`,
        slug,
        status: 'REGISTRATION',
        organizerId,
        stages: {
          create: {
            order: 1,
            name: 'Arbre',
            format: 'SINGLE_ELIMINATION',
            settings: { bestOf: 3, seeding: 'MANUAL', thirdPlaceMatch: false },
          },
        },
      },
    });
    id = created.id;
    for (let seed = 1; seed <= 4; seed++) {
      await prisma.participant.create({
        data: { tournamentId: id, displayName: `Joueur ${seed}`, seed },
      });
    }
    await http().post(`/tournaments/${id}/start`).set(as('organizer')).expect(200);
    const { matches } = (
      await http().get(`/me/tournaments/${id}/stages/1/matches`).set(as('organizer')).expect(200)
    ).body as StageMatches;
    [semi1, semi2] = matches.filter((match) => match.round === 1) as [PublicMatch, PublicMatch];
    final = matches.find((match) => match.round === 2) as PublicMatch;
  });

  afterAll(async () => {
    await prisma.tournament.deleteMany({ where: { slug } });
    await prisma.user.deleteMany({ where: { email: { endsWith: `@${DOMAIN}` } } });
    await app.close();
  });

  it('liste les matchs à pronostiquer, sans connexion comme connecté', async () => {
    const anonymous = await overview();
    expect(anonymous.isOrganizer).toBe(false);
    expect(Date.parse(anonymous.serverTime)).not.toBeNaN();
    // La finale attend ses qualifiés : elle n'est pas encore pronostiquable.
    expect(anonymous.matches.map((match) => match.matchId).sort()).toEqual(
      [semi1.id, semi2.id].sort(),
    );
    expect(anonymous.matches[0]).toMatchObject({
      locked: false,
      locksAt: null,
      crowd: { total: 0, picks: {} },
      mine: null,
    });
    // De quoi afficher chaque match seul : nom du tour, phase, participants.
    expect(anonymous.matches.map((match) => match.label)).toEqual(['Demi-finales', 'Demi-finales']);
    expect(anonymous.matches[0]?.match.stage).toEqual({
      order: 1,
      name: 'Arbre',
      format: 'SINGLE_ELIMINATION',
    });
    expect(anonymous.participants.map((item) => item.displayName).sort()).toEqual([
      'Joueur 1',
      'Joueur 2',
      'Joueur 3',
      'Joueur 4',
    ]);
    expect((await overview('organizer')).isOrganizer).toBe(true);
  });

  it('enregistre, remplace et compte un pronostic par compte', async () => {
    await http()
      .put(`/matches/${semi1.id}/prediction`)
      .send({ winnerId: players(semi1)[0] })
      .expect(401);

    const first = (
      await predict('alice', semi1, { winnerId: players(semi1)[0], loserScore: 1 }).expect(200)
    ).body as MatchPredictions;
    expect(first.mine).toEqual({
      winnerId: players(semi1)[0],
      loserScore: 1,
      status: 'PENDING',
      points: null,
    });

    // Alice change d'avis : un seul pronostic, le dernier.
    const changed = (await predict('alice', semi1, { winnerId: players(semi1)[1] }).expect(200))
      .body as MatchPredictions;
    expect(changed.mine).toMatchObject({ winnerId: players(semi1)[1], loserScore: null });
    expect(changed.crowd).toEqual({ total: 1, picks: { [players(semi1)[1]!]: 1 } });

    await predict('bob', semi1, { winnerId: players(semi1)[0] }).expect(200);
    expect((await stateOf(semi1, 'bob'))?.crowd).toEqual({
      total: 2,
      picks: { [players(semi1)[0]!]: 1, [players(semi1)[1]!]: 1 },
    });
    expect((await stateOf(semi1))?.mine).toBeNull();
  });

  it('refuse un pronostic incohérent', async () => {
    const stranger = players(semi2)[0];
    const res = await predict('alice', semi1, { winnerId: stranger }).expect(400);
    expect((res.body as ApiError).issues?.[0]?.path).toBe('winnerId');
    // BO3 : le perdant gagne au plus une manche.
    await predict('alice', semi1, { winnerId: players(semi1)[0], loserScore: 2 }).expect(400);
    await predict('alice', semi1, { loserScore: 1 }).expect(400);
    // Finale : ses participants ne sont pas encore connus.
    await http()
      .put(`/matches/${final.id}/prediction`)
      .set(as('alice'))
      .send({ winnerId: players(semi1)[0] })
      .expect(409);
  });

  it('refuse les pronostics de l’organisateur : il saisit les résultats', async () => {
    const res = await predict('organizer', semi1, { winnerId: players(semi1)[0] }).expect(403);
    expect((res.body as ApiError).message).toContain('organisez');
  });

  it('ferme à l’heure de fermeture, sur l’horloge du serveur', async () => {
    await prisma.match.update({
      where: { id: semi2.id },
      data: { predictionsLockAt: new Date(Date.now() - 1000) },
    });
    await predict('alice', semi2, { winnerId: players(semi2)[0] }).expect(409);
    expect(await stateOf(semi2)).toMatchObject({ locked: true, locksAt: expect.any(String) });

    const later = new Date(Date.now() + 3_600_000);
    await prisma.match.update({ where: { id: semi2.id }, data: { predictionsLockAt: later } });
    await predict('alice', semi2, { winnerId: players(semi2)[0] }).expect(200);
    expect(await stateOf(semi2)).toMatchObject({ locked: false, locksAt: later.toISOString() });
  });

  it('retire un pronostic tant que le match est ouvert', async () => {
    await predict('bob', semi2, { winnerId: players(semi2)[1] }).expect(200);
    await http().delete(`/matches/${semi2.id}/prediction`).set(as('bob')).expect(204);
    expect((await stateOf(semi2, 'bob'))?.mine).toBeNull();
  });

  it('cache les pronostics des autres jusqu’au début du match', async () => {
    const res = await http()
      .get(`/tournaments/${slug}/matches/${semi1.id}/predictions`)
      .expect(409);
    expect((res.body as ApiError).message).toContain('début du match');
  });

  it('aucune modification possible après le début du match', async () => {
    await http().post(`/tournaments/${id}/matches/${semi1.id}/start`).set(as('alice')).expect(403);
    await http()
      .post(`/tournaments/${id}/matches/${semi1.id}/start`)
      .set(as('organizer'))
      .expect(204);
    await http()
      .post(`/tournaments/${id}/matches/${semi1.id}/start`)
      .set(as('organizer'))
      .expect(409);

    const before = await prisma.prediction.findMany({ where: { matchId: semi1.id } });
    const res = await predict('alice', semi1, { winnerId: players(semi1)[0] }).expect(409);
    expect((res.body as ApiError).message).toContain('fermés');
    await http().delete(`/matches/${semi1.id}/prediction`).set(as('alice')).expect(409);
    // Qui n'avait pas pronostiqué ne le peut plus non plus.
    await predict('carol', semi1, { winnerId: players(semi1)[0] }).expect(409);
    expect(await prisma.prediction.findMany({ where: { matchId: semi1.id } })).toEqual(before);
    expect(await stateOf(semi1)).toMatchObject({ locked: true });
  });

  it('montre les pronostics de chacun après le début, puis leur résultat', async () => {
    const crowd = (
      await http().get(`/tournaments/${slug}/matches/${semi1.id}/predictions`).expect(200)
    ).body as MatchCrowdPredictions;
    expect(crowd.total).toBe(2);
    expect(crowd.entries.map((entry) => [entry.displayName, entry.winnerId])).toEqual([
      ['alice', players(semi1)[1]],
      ['bob', players(semi1)[0]],
    ]);

    // Le joueur de la place 1 gagne 2-1 : Bob avait raison, Alice non.
    await http()
      .put(`/tournaments/${id}/matches/${semi1.id}/result`)
      .set(as('organizer'))
      .send({ scores: [2, 1] })
      .expect(204);
    expect((await stateOf(semi1, 'bob'))?.mine?.status).toBe('CORRECT');
    expect((await stateOf(semi1, 'alice'))?.mine?.status).toBe('WRONG');
  });

  it('pronostics envoyés pendant le lancement : aucun n’est accepté après', async () => {
    const [, ...answers] = await Promise.all([
      http().post(`/tournaments/${id}/matches/${semi2.id}/start`).set(as('organizer')),
      ...(['alice', 'bob', 'carol'] as const).map((who) =>
        predict(who, semi2, { winnerId: players(semi2)[1] }),
      ),
    ]);
    expect(answers.every((res) => res.status === 200 || res.status === 409)).toBe(true);
    // Le match verrouillé sérialise tout : un pronostic accepté l'a été avant le lancement.
    const { startedAt } = await prisma.match.findUniqueOrThrow({ where: { id: semi2.id } });
    const saved = await prisma.prediction.findMany({ where: { matchId: semi2.id } });
    for (const row of saved)
      expect(row.updatedAt.getTime()).toBeLessThanOrEqual(startedAt!.getTime());
  });

  it('cache un tournoi privé et respecte le mode arbre complet', async () => {
    await prisma.tournament.update({ where: { id }, data: { visibility: 'PRIVATE' } });
    await predict('alice', semi2, { winnerId: players(semi2)[0] }).expect(404);
    await http().get(`/tournaments/${slug}/predictions`).expect(404);
    await prisma.tournament.update({ where: { id }, data: { visibility: 'PUBLIC' } });

    await prisma.stage.updateMany({
      where: { tournamentId: id },
      data: { predictionMode: 'BRACKET' },
    });
    await predict('alice', semi2, { winnerId: players(semi2)[0] }).expect(409);
    expect((await overview()).matches).toEqual([]);
    await prisma.stage.updateMany({
      where: { tournamentId: id },
      data: { predictionMode: 'MATCH' },
    });
  });
});
