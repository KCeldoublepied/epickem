import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AuditEntry, Page, StageMatches } from '@epickem/shared';
import { AppModule } from '../src/app.module';
import { validateEnv } from '../src/config/env';
import { PrismaService } from '../src/prisma/prisma.service';

// Journal d'audit (#26) sur une vraie base PostgreSQL, protections du déclencheur comprises.
const DOMAIN = 'audit.e2e.test';
// Lettre propre au fichier : deux fichiers lancés dans la même milliseconde ne se mélangent pas.
const run = `a${Date.now().toString(36)}`;

describe('journal d’audit', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const tokens = { organizer: '', other: '' };
  let organizerId = '';
  let tournamentId = '';
  const seeds: string[] = [];

  const http = () => request(app.getHttpServer());
  const as = (who: keyof typeof tokens) => ({ Authorization: `Bearer ${tokens[who]}` });
  const journal = async () =>
    (
      (await http().get(`/me/tournaments/${tournamentId}/audit`).set(as('organizer')).expect(200))
        .body as Page<AuditEntry>
    ).items;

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

    for (const who of ['organizer', 'other'] as const) {
      const res = await http()
        .post('/auth/register')
        .set('x-session-transport', 'bearer')
        .send({
          email: `${who}-${run}@${DOMAIN}`,
          username: `au_${who.slice(0, 5)}_${run}`,
          displayName: who === 'organizer' ? `Orga ${run}` : `Autre ${run}`,
          password: 'mot de passe solide',
        })
        .expect(201);
      const body = res.body as { token: string; user: { id: string } };
      tokens[who] = body.token;
      if (who === 'organizer') organizerId = body.user.id;
    }

    const tournament = await prisma.tournament.create({
      data: {
        name: `Audit ${run}`,
        slug: `audit-${run}`,
        status: 'REGISTRATION',
        organizerId,
        stages: {
          create: {
            order: 1,
            name: 'Phase finale',
            format: 'SINGLE_ELIMINATION',
            settings: { bestOf: 3, seeding: 'MANUAL' },
          },
        },
      },
    });
    tournamentId = tournament.id;
    for (const name of ['Alpha', 'Bravo']) {
      const participant = await prisma.participant.create({
        data: { tournamentId, displayName: name, seed: seeds.length + 1 },
      });
      seeds.push(participant.id);
    }
  });

  afterAll(async () => {
    await prisma.tournament.deleteMany({ where: { slug: `audit-${run}` } });
    await prisma.user.deleteMany({ where: { email: { endsWith: `@${DOMAIN}` } } });
    await app.close();
  });

  it('consigne seeding, lancement, résultat et correction, avec auteur et instantanés', async () => {
    await http()
      .put(`/tournaments/${tournamentId}/seeds`)
      .set(as('organizer'))
      .send({ participantIds: [...seeds].reverse() })
      .expect(204);
    await http().post(`/tournaments/${tournamentId}/start`).set(as('organizer')).expect(200);

    const { matches } = (
      await http()
        .get(`/me/tournaments/${tournamentId}/stages/1/matches`)
        .set(as('organizer'))
        .expect(200)
    ).body as StageMatches;
    const final = matches[0];
    if (!final) throw new Error('Finale absente');
    const report = (scores: [number, number]) =>
      http()
        .put(`/tournaments/${tournamentId}/matches/${final.id}/result`)
        .set(as('organizer'))
        .send({ scores })
        .expect(204);
    await report([2, 0]);
    await report([1, 2]);

    const entries = await journal();
    // Du plus récent au plus ancien.
    expect(entries.map((entry) => entry.action)).toEqual([
      'match.result_corrected',
      'match.result_recorded',
      'tournament.started',
      'seeds.updated',
    ]);
    expect(entries.every((entry) => entry.actor?.displayName === `Orga ${run}`)).toBe(true);
    expect(entries[0]).toMatchObject({
      before: { round: 'Finale', players: ['Bravo', 'Alpha'], scores: [2, 0] },
      after: { round: 'Finale', players: ['Bravo', 'Alpha'], scores: [1, 2] },
    });
    expect(entries[2]).toMatchObject({ after: { participants: 2 } });
    expect(entries[3]).toMatchObject({
      before: { order: ['Alpha', 'Bravo'] },
      after: { order: ['Bravo', 'Alpha'] },
    });
  });

  it('réserve le journal à l’organisateur', async () => {
    await http().get(`/me/tournaments/${tournamentId}/audit`).set(as('other')).expect(403);
    await http().get(`/me/tournaments/${tournamentId}/audit`).expect(401);
  });

  it('pagine du plus récent au plus ancien', async () => {
    const first = (
      await http()
        .get(`/me/tournaments/${tournamentId}/audit`)
        .query({ limit: 3 })
        .set(as('organizer'))
        .expect(200)
    ).body as Page<AuditEntry>;
    expect(first.items).toHaveLength(3);
    const second = (
      await http()
        .get(`/me/tournaments/${tournamentId}/audit`)
        .query({ limit: 3, cursor: first.nextCursor })
        .set(as('organizer'))
        .expect(200)
    ).body as Page<AuditEntry>;
    expect(second.items.map((entry) => entry.action)).toEqual(['seeds.updated']);
    expect(second.nextCursor).toBeNull();
  });

  it('refuse toute modification ou suppression, même directe en base', async () => {
    const [entry] = await prisma.auditLog.findMany({ where: { tournamentId }, take: 1 });
    if (!entry) throw new Error('Journal vide');
    await expect(
      prisma.auditLog.update({ where: { id: entry.id }, data: { action: 'falsifiée' } }),
    ).rejects.toThrow(/ajout seul/);
    await expect(prisma.auditLog.delete({ where: { id: entry.id } })).rejects.toThrow(/ajout seul/);
  });

  it('survit à la suppression du compte de son auteur, sans le nommer', async () => {
    const before = await prisma.auditLog.count({ where: { tournamentId } });
    await prisma.user.delete({ where: { id: organizerId } });
    const rows = await prisma.auditLog.findMany({ where: { tournamentId } });
    expect(rows).toHaveLength(before);
    expect(rows.every((row) => row.actorId === null)).toBe(true);
  });
});
