// Annonces aux lecteurs d'écran quand le planning d'un tournoi change en direct (#21).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  globalLeaderboardQuerySchema,
  leaderboardQuerySchema,
  scheduleAnnouncements,
} from '../dist/index.js';

const participants = [
  { id: 'a', displayName: 'Alice', seed: 1 },
  { id: 'b', displayName: 'Bob', seed: 2 },
  { id: 'c', displayName: 'Chloé', seed: 3 },
  { id: 'd', displayName: 'David', seed: 4 },
];

const slot = (participantId, score = null, isWinner = null) => ({
  participantId,
  isBye: false,
  score,
  isWinner,
});

const match = (id, slots, status = 'COMPLETED') => ({
  id,
  round: 1,
  position: 1,
  bracketSide: null,
  groupLabel: null,
  bestOf: 3,
  status,
  scheduledAt: null,
  startedAt: null,
  completedAt: null,
  slots,
  winnerNextMatchId: null,
  loserNextMatchId: null,
  stage: { order: 1, name: 'Phase finale' },
});

const schedule = ({ live = [], recent = [] } = {}) => ({
  live,
  upcoming: [],
  recent,
  participants,
});

describe('scheduleAnnouncements', () => {
  it('n’annonce rien au premier chargement', () => {
    const next = schedule({ recent: [match('m1', [slot('a', 2, true), slot('b', 0, false)])] });
    assert.deepEqual(scheduleAnnouncements(null, next), []);
  });

  it('annonce un nouveau résultat, vainqueur en premier', () => {
    const next = schedule({ recent: [match('m1', [slot('a', 1, false), slot('b', 2, true)])] });
    assert.deepEqual(scheduleAnnouncements(schedule(), next), [
      'Résultat : Bob bat Alice (2 à 1).',
    ]);
  });

  it('annonce un match qui commence, et pas deux fois le même', () => {
    const live = [match('m1', [slot('a'), slot('b')], 'LIVE')];
    assert.deepEqual(scheduleAnnouncements(schedule(), schedule({ live })), [
      'En cours : Alice contre Bob.',
    ]);
    assert.deepEqual(scheduleAnnouncements(schedule({ live }), schedule({ live })), []);
  });

  it('décrit forfait, match nul, score inconnu et place à déterminer', () => {
    const recent = [
      match('m1', [slot('a', 0, true), slot('b', -1, false)]),
      match('m2', [slot('c', 1, null), slot('d', 1, null)]),
      match('m3', [slot('a', null, true), slot(null)]),
    ];
    assert.deepEqual(scheduleAnnouncements(schedule(), schedule({ recent })), [
      'Résultat : Alice gagne par forfait contre Bob.',
      'Résultat : Chloé et David : match nul (1 à 1).',
      'Résultat : Alice bat À déterminer.',
    ]);
  });

  it('résume au-delà de trois nouveautés', () => {
    const recent = ['m1', 'm2', 'm3', 'm4'].map((id) =>
      match(id, [slot('a', 2, true), slot('b', 0, false)]),
    );
    assert.deepEqual(scheduleAnnouncements(schedule(), schedule({ recent })), [
      '4 nouveaux résultats.',
    ]);
  });
});

describe('paramètres des classements', () => {
  it('pagine par 50 par défaut et borne la page', () => {
    assert.deepEqual(leaderboardQuerySchema.parse({}), { limit: 50, offset: 0 });
    assert.deepEqual(leaderboardQuerySchema.parse({ limit: '10', offset: '20' }), {
      limit: 10,
      offset: 20,
    });
    assert.equal(leaderboardQuerySchema.safeParse({ limit: '101' }).success, false);
    assert.equal(leaderboardQuerySchema.safeParse({ offset: '-1' }).success, false);
  });

  it('n’accepte qu’un identifiant de saison valide', () => {
    assert.equal(globalLeaderboardQuerySchema.safeParse({ season: 'abc' }).success, false);
    const season = '11111111-1111-4111-8111-111111111111';
    assert.equal(globalLeaderboardQuerySchema.parse({ season }).season, season);
  });
});
