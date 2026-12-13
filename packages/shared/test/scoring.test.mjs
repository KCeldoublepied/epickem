// Réglage du barème des pronostics (#19) : valeurs par défaut et validation.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { DEFAULT_SCORING, SCORING_PROGRESSIONS, scoringSchema } from '../dist/index.js';

const issuePaths = (result) => result.error.issues.map((issue) => issue.path.join('.'));

describe('barème des pronostics', () => {
  it('donne le barème par défaut pour une colonne vide ({} en base)', () => {
    assert.deepEqual(scoringSchema.parse({}), {
      winnerPoints: 10,
      exactScoreBonus: 5,
      progression: 'LINEAR',
    });
    assert.deepEqual(DEFAULT_SCORING, scoringSchema.parse({}));
  });

  it('donne aussi le barème par défaut quand il est absent', () => {
    assert.deepEqual(scoringSchema.parse(undefined), DEFAULT_SCORING);
  });

  it('garde ce que l’organisateur a réglé et complète le reste', () => {
    assert.deepEqual(scoringSchema.parse({ winnerPoints: 3, progression: 'DOUBLING' }), {
      winnerPoints: 3,
      exactScoreBonus: 5,
      progression: 'DOUBLING',
    });
  });

  it('accepte chaque progression', () => {
    for (const progression of SCORING_PROGRESSIONS) {
      assert.equal(scoringSchema.parse({ progression }).progression, progression);
    }
  });

  it('accepte un bonus de score exact nul', () => {
    assert.equal(scoringSchema.parse({ exactScoreBonus: 0 }).exactScoreBonus, 0);
  });

  it('refuse un bon vainqueur qui ne rapporte rien', () => {
    assert.deepEqual(issuePaths(scoringSchema.safeParse({ winnerPoints: 0 })), ['winnerPoints']);
  });

  it('refuse les points négatifs, décimaux, trop grands ou qui ne sont pas des nombres', () => {
    for (const exactScoreBonus of [-1, 2.5, 1001, '5', null]) {
      const result = scoringSchema.safeParse({ exactScoreBonus });
      assert.deepEqual(issuePaths(result), ['exactScoreBonus'], String(exactScoreBonus));
    }
  });

  it('refuse une progression inconnue', () => {
    const result = scoringSchema.safeParse({ progression: 'EXPONENTIAL' });
    assert.deepEqual(issuePaths(result), ['progression']);
    assert.equal(result.error.issues[0].message, 'Progression inconnue.');
  });
});
