import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { GameDetail, GameSummary } from '@epickem/shared';
import { AppModule } from '../src/app.module';
import { validateEnv } from '../src/config/env';
import { PrismaService } from '../src/prisma/prisma.service';

// Gestion des jeux et statistiques (#13), sur une vraie base PostgreSQL.
const DOMAIN = 'jeux.e2e.test';
// Lettre propre au fichier : deux fichiers lancés dans la même milliseconde ne se mélangent pas.
const run = `g${Date.now().toString(36)}`;

describe('jeux', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let owner = '';
  let other = '';
  let game: GameSummary;

  const http = () => request(app.getHttpServer());
  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
  const detail = async (slug: string, token?: string) => {
    const req = http().get(`/games/${slug}`);
    return (await (token ? req.set(bearer(token)) : req).expect(200)).body as GameDetail;
  };
  const declaration = (stats: object[], name = `Échecs ${run}`) => ({ name, stats });

  async function register(name: string): Promise<string> {
    const res = await http()
      .post('/auth/register')
      .set('x-session-transport', 'bearer')
      .send({
        email: `${name}-${run}@${DOMAIN}`,
        username: `${name}_${run}`,
        password: 'mot de passe solide',
      })
      .expect(201);
    return (res.body as { token: string }).token;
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
    owner = await register('auteur');
    other = await register('autre');
    game = (
      await http()
        .post('/games')
        .set(bearer(owner))
        .send(
          declaration([
            { label: 'Ouverture', type: 'CHOICE', scope: 'MATCH_GAME', options: ['Sicilienne'] },
            { label: 'Coups', type: 'NUMBER' },
          ]),
        )
        .expect(201)
    ).body as GameSummary;
  });

  afterAll(async () => {
    await prisma.tournament.deleteMany({ where: { slug: { endsWith: `-${run}` } } });
    await prisma.game.deleteMany({ where: { name: { endsWith: run } } });
    await prisma.user.deleteMany({ where: { email: { endsWith: `@${DOMAIN}` } } });
    await app.close();
  });

  it('montre le jeu à tous, modifiable par son auteur seulement', async () => {
    const seen = await detail(game.slug);
    expect(seen).toMatchObject({ name: `Échecs ${run}`, tournamentCount: 0, canEdit: false });
    expect(seen.stats.map((stat) => [stat.key, stat.options])).toEqual([
      ['coups', []],
      ['ouverture', ['Sicilienne']],
    ]);
    expect((await detail(game.slug, owner)).canEdit).toBe(true);
    expect((await detail(game.slug, other)).canEdit).toBe(false);
    await http().get('/games/inconnu').expect(404);
  });

  it('modifie le jeu : une statistique reprise garde sa clé, une absente disparaît', async () => {
    const before = await detail(game.slug, owner);
    const opening = before.stats.find((stat) => stat.key === 'ouverture');
    const body = declaration(
      [
        {
          id: opening?.id,
          label: 'Ouverture jouée',
          type: 'CHOICE',
          scope: 'MATCH_GAME',
          options: ['Sicilienne', 'Française'],
        },
        { label: 'Durée', type: 'NUMBER', scope: 'MATCH_GAME' },
      ],
      `Échecs rapides ${run}`,
    );
    await http().put(`/games/${game.id}`).set(bearer(other)).send(body).expect(403);
    await http().put(`/games/${game.id}`).send(body).expect(401);
    const updated = (
      await http().put(`/games/${game.id}`).set(bearer(owner)).send(body).expect(200)
    ).body as GameSummary;
    expect(updated.slug).toBe(`echecs-rapides-${run}`);

    const after = await detail(updated.slug, owner);
    expect(after.stats.map((stat) => [stat.key, stat.label, stat.options])).toEqual([
      ['duree', 'Durée', []],
      ['ouverture', 'Ouverture jouée', ['Sicilienne', 'Française']],
    ]);
    game = updated;
  });

  it('refuse une statistique d’un autre jeu', async () => {
    // Jeu d'un autre compte, créé ici : la base de la CI n'a pas de seed.
    const otherGame = (
      await http()
        .post('/games')
        .set(bearer(other))
        .send(declaration([{ label: 'Buts', type: 'NUMBER' }], `Babyfoot ${run}`))
        .expect(201)
    ).body as GameSummary;
    const foreign = await prisma.gameStat.findFirstOrThrow({ where: { gameId: otherGame.id } });
    await http()
      .put(`/games/${game.id}`)
      .set(bearer(owner))
      .send(declaration([{ id: foreign.id, label: 'Pirate', type: 'NUMBER' }], game.name))
      .expect(404);
    expect(await prisma.gameStat.findUnique({ where: { id: foreign.id } })).toMatchObject({
      label: foreign.label,
    });
  });

  it('ne supprime pas un jeu utilisé, puis le supprime une fois libre', async () => {
    const tournament = await prisma.tournament.create({
      data: { name: 'Tournoi', slug: `tournoi-${run}`, gameId: game.id },
    });
    await http().delete(`/games/${game.id}`).set(bearer(other)).expect(403);
    await http().delete(`/games/${game.id}`).set(bearer(owner)).expect(409);
    expect((await detail(game.slug)).tournamentCount).toBe(1);

    await prisma.tournament.delete({ where: { id: tournament.id } });
    await http().delete(`/games/${game.id}`).set(bearer(owner)).expect(204);
    await http().get(`/games/${game.slug}`).expect(404);
  });
});
