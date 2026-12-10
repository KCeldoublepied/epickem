import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PublicMatch, PublicStage, StageMatches } from '@epickem/shared';
import { AppModule } from '../src/app.module';
import { validateEnv } from '../src/config/env';
import { PrismaService } from '../src/prisma/prisma.service';

// Double élimination (#27) jouée de bout en bout par l'API, sur une vraie base PostgreSQL.
const DOMAIN = 'double.e2e.test';
// Lettre propre au fichier : deux fichiers lancés dans la même milliseconde ne se mélangent pas.
const run = `d${Date.now().toString(36)}`;

describe('double élimination', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let token = '';
  let organizerId = '';
  /** Participants par tournoi et par tête de série. */
  const seeds = new Map<string, Map<number, string>>();

  const http = () => request(app.getHttpServer());
  const auth = () => ({ Authorization: `Bearer ${token}` });
  const matches = async (id: string) =>
    (
      (await http().get(`/me/tournaments/${id}/stages/1/matches`).set(auth()).expect(200))
        .body as StageMatches
    ).matches;
  const at = (all: PublicMatch[], side: string, round: number, position: number) => {
    const found = all.find(
      (m) => m.bracketSide === side && m.round === round && m.position === position,
    );
    if (!found) throw new Error(`${side} ${round}.${position} absent`);
    return found;
  };
  const seedOf = (id: string, participantId: string | null) =>
    [...(seeds.get(id) ?? [])].find(([, pid]) => pid === participantId)?.[0] ?? null;
  const report = (id: string, matchId: string, scores: [number, number]) =>
    http().put(`/tournaments/${id}/matches/${matchId}/result`).set(auth()).send({ scores });

  async function tournament(name: string, players: number, settings: object): Promise<string> {
    const created = await prisma.tournament.create({
      data: {
        name: `${name} ${run}`,
        slug: `${name}-${run}`,
        status: 'REGISTRATION',
        organizerId,
        stages: {
          create: { order: 1, name: 'Phase finale', format: 'DOUBLE_ELIMINATION', settings },
        },
      },
    });
    const bySeed = new Map<number, string>();
    for (let seed = 1; seed <= players; seed++) {
      const participant = await prisma.participant.create({
        data: { tournamentId: created.id, displayName: `Joueur ${seed}`, seed },
      });
      bySeed.set(seed, participant.id);
    }
    seeds.set(created.id, bySeed);
    await http().post(`/tournaments/${created.id}/start`).set(auth()).expect(200);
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
        username: `de_${run}`,
        password: 'mot de passe solide',
      })
      .expect(201);
    ({ token } = res.body as { token: string });
    organizerId = (res.body as { user: { id: string } }).user.id;
  });

  afterAll(async () => {
    await prisma.tournament.deleteMany({ where: { slug: { endsWith: `-${run}` } } });
    await prisma.user.deleteMany({ where: { email: { endsWith: `@${DOMAIN}` } } });
    await app.close();
  });

  it('5 joueurs : génère les deux tableaux, et les exempts passent d’office', async () => {
    const id = await tournament('cinq', 5, { bestOf: 1, seeding: 'MANUAL', grandFinalReset: true });
    const all = await matches(id);
    const sides = (side: string) => all.filter((match) => match.bracketSide === side).length;
    expect([sides('WINNERS'), sides('LOSERS'), sides('GRAND_FINAL')]).toEqual([7, 6, 2]);

    // Deux matchs d'exempts nourrissent le 2e match perdant du tour 1 : il n'a pas lieu.
    expect(at(all, 'LOSERS', 1, 2).status).toBe('COMPLETED');
    expect(at(all, 'LOSERS', 1, 2).slots.every((slot) => slot.isBye)).toBe(true);

    // Le perdant du seul vrai match du 1er tour traverse le tour 1 perdant sans jouer.
    await report(id, at(all, 'WINNERS', 1, 2).id, [0, 1]).expect(204);
    const after = await matches(id);
    expect(at(after, 'LOSERS', 1, 1).status).toBe('COMPLETED');
    expect(seedOf(id, at(after, 'LOSERS', 2, 1).slots[0]?.participantId ?? null)).toBe(4);
    expect(seedOf(id, at(after, 'WINNERS', 2, 1).slots[1]?.participantId ?? null)).toBe(5);
  });

  it('se joue jusqu’au bout : revanche annulée si le tableau gagnant l’emporte', async () => {
    const id = [...seeds.keys()][0] as string;
    // La place 1 gagne toujours : le vainqueur du tableau gagnant remporte la grande finale.
    for (let guard = 0; guard < 20; guard++) {
      const ready = (await matches(id)).find(
        (match) =>
          match.status === 'SCHEDULED' && match.slots.every((slot) => slot.participantId !== null),
      );
      if (!ready) break;
      await report(id, ready.id, [1, 0]).expect(204);
    }
    const all = await matches(id);
    expect(at(all, 'GRAND_FINAL', 2, 1).status).toBe('CANCELLED');
    expect((await prisma.tournament.findUniqueOrThrow({ where: { id } })).status).toBe('COMPLETED');

    const stages = (await http().get(`/tournaments/cinq-${run}/stages`).expect(200))
      .body as PublicStage[];
    expect(stages[0]?.progress.played).toBe(stages[0]?.progress.total);

    // La revanche annulée ne se saisit pas.
    await report(id, at(all, 'GRAND_FINAL', 2, 1).id, [1, 0]).expect(409);
  });

  it('revanche jouée quand le finaliste du tableau perdant gagne la grande finale', async () => {
    const id = await tournament('deux', 2, { bestOf: 1, seeding: 'MANUAL', grandFinalReset: true });
    await report(id, at(await matches(id), 'WINNERS', 1, 1).id, [1, 0]).expect(204);

    const final = at(await matches(id), 'GRAND_FINAL', 1, 1);
    expect(final.slots.map((slot) => seedOf(id, slot.participantId))).toEqual([1, 2]);
    await report(id, final.id, [0, 1]).expect(204);
    const reset = at(await matches(id), 'GRAND_FINAL', 2, 1);
    expect(reset.status).toBe('SCHEDULED');
    expect(reset.slots.map((slot) => seedOf(id, slot.participantId))).toEqual([1, 2]);
    expect((await prisma.tournament.findUniqueOrThrow({ where: { id } })).status).toBe(
      'IN_PROGRESS',
    );

    // Erreur de saisie : la finale corrigée en faveur du tableau gagnant annule la revanche.
    await report(id, final.id, [1, 0]).expect(204);
    expect(at(await matches(id), 'GRAND_FINAL', 2, 1).status).toBe('CANCELLED');
    expect((await prisma.tournament.findUniqueOrThrow({ where: { id } })).status).toBe('COMPLETED');

    // Et dans l'autre sens, elle redevient à jouer ; une fois jouée, la finale est figée.
    await report(id, final.id, [0, 1]).expect(204);
    await report(id, reset.id, [0, 1]).expect(204);
    expect((await prisma.tournament.findUniqueOrThrow({ where: { id } })).status).toBe('COMPLETED');
    await report(id, final.id, [1, 0]).expect(409);

    const journal = await prisma.auditLog.findMany({
      where: { tournamentId: id, action: { startsWith: 'match.' } },
      orderBy: { createdAt: 'asc' },
    });
    expect(journal.map((row) => (row.after as { round: string }).round)).toContain(
      'Grande finale (revanche)',
    );
  });
});
