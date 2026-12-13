// Calcul des points d'un pronostic de match selon le barème (#19).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { DEFAULT_SCORING } from '@epickem/shared';

import { maxPredictionPoints, roundMultiplier, sameScore, scorePrediction } from '../dist/index.js';

const scoring = (overrides = {}) => ({ ...DEFAULT_SCORING, ...overrides });
/** Résultat : A gagne 2-1 contre B. */
const aWins = { winnerId: 'A', score: { A: 2, B: 1 } };
const points = (prediction, outcome = aWins, round = 1, barème = scoring()) =>
  scorePrediction(barème, prediction, outcome, round);

describe('roundMultiplier', () => {
  it('FLAT : le même multiplicateur à chaque tour', () => {
    assert.deepEqual(
      [1, 2, 3, 4, 5].map((r) => roundMultiplier('FLAT', r)),
      [1, 1, 1, 1, 1],
    );
  });

  it('LINEAR : un cran de plus à chaque tour', () => {
    assert.deepEqual(
      [1, 2, 3, 4, 5].map((r) => roundMultiplier('LINEAR', r)),
      [1, 2, 3, 4, 5],
    );
  });

  it('DOUBLING : doublé à chaque tour', () => {
    assert.deepEqual(
      [1, 2, 3, 4, 5].map((r) => roundMultiplier('DOUBLING', r)),
      [1, 2, 4, 8, 16],
    );
  });

  it('refuse un tour qui n’est pas un entier à partir de 1', () => {
    for (const round of [0, -1, 1.5, Number.NaN]) {
      assert.throws(() => roundMultiplier('LINEAR', round), RangeError, String(round));
    }
  });
});

describe('sameScore', () => {
  it('ne dépend pas de l’ordre des participants', () => {
    assert.equal(sameScore({ A: 2, B: 1 }, { B: 1, A: 2 }), true);
  });

  it('distingue un score inversé, différent ou sur d’autres participants', () => {
    assert.equal(sameScore({ A: 2, B: 1 }, { A: 1, B: 2 }), false);
    assert.equal(sameScore({ A: 2, B: 1 }, { A: 2, B: 0 }), false);
    assert.equal(sameScore({ A: 2, B: 1 }, { A: 2, C: 1 }), false);
    assert.equal(sameScore({ A: 2, B: 1 }, { A: 2 }), false);
    assert.equal(sameScore({ A: 2 }, { A: 2, B: 1 }), false);
  });
});

describe('scorePrediction', () => {
  it('bon vainqueur et score exact : points du vainqueur + bonus', () => {
    assert.deepEqual(points({ winnerId: 'A', score: { A: 2, B: 1 } }), {
      status: 'CORRECT',
      points: 15,
      winnerPoints: 10,
      exactScoreBonus: 5,
      multiplier: 1,
    });
  });

  it('bon vainqueur, mauvais score : points du vainqueur seulement (PARTIAL)', () => {
    const result = points({ winnerId: 'A', score: { A: 2, B: 0 } });
    assert.equal(result.status, 'PARTIAL');
    assert.equal(result.points, 10);
    assert.equal(result.exactScoreBonus, 0);
  });

  it('bon vainqueur sans score pronostiqué : CORRECT, sans bonus', () => {
    assert.deepEqual(points({ winnerId: 'A' }), {
      status: 'CORRECT',
      points: 10,
      winnerPoints: 10,
      exactScoreBonus: 0,
      multiplier: 1,
    });
    assert.equal(points({ winnerId: 'A', score: null }).points, 10);
  });

  it('score final inconnu (forfait…) : le bon vainqueur gagne ses points, sans bonus', () => {
    const result = points({ winnerId: 'A', score: { A: 2, B: 1 } }, { winnerId: 'A' });
    assert.equal(result.status, 'CORRECT');
    assert.equal(result.points, 10);
  });

  it('mauvais vainqueur : 0 point, même avec le score « inversé »', () => {
    const result = points({ winnerId: 'B', score: { A: 1, B: 2 } });
    assert.equal(result.status, 'WRONG');
    assert.equal(result.points, 0);
    assert.equal(result.winnerPoints, 0);
  });

  it('match annulé ou sans vainqueur : VOID, 0 point', () => {
    const result = points({ winnerId: 'A', score: { A: 2, B: 1 } }, { winnerId: null });
    assert.equal(result.status, 'VOID');
    assert.equal(result.points, 0);
  });

  it('vainqueur pronostiqué disparu (donnée manquante) : VOID, 0 point', () => {
    const result = points({ winnerId: null });
    assert.equal(result.status, 'VOID');
    assert.equal(result.points, 0);
  });

  it('bonus nul : le score exact ne rapporte rien de plus, mais reste CORRECT', () => {
    const result = points(
      { winnerId: 'A', score: { A: 2, B: 1 } },
      aWins,
      1,
      scoring({ exactScoreBonus: 0 }),
    );
    assert.equal(result.status, 'CORRECT');
    assert.equal(result.points, 10);
  });

  it('multiplie vainqueur et bonus selon le tour', () => {
    const perfect = { winnerId: 'A', score: { A: 2, B: 1 } };
    // Barème par défaut (LINEAR) : 15 au 1er tour, 30 au 2e, 45 au 3e.
    assert.deepEqual(
      [1, 2, 3].map((round) => points(perfect, aWins, round).points),
      [15, 30, 45],
    );
    const doubling = scoring({ progression: 'DOUBLING' });
    assert.deepEqual(
      [1, 2, 3, 4].map((round) => points(perfect, aWins, round, doubling).points),
      [15, 30, 60, 120],
    );
  });

  it('une finale rapporte plus qu’un premier tour, sauf avec FLAT', () => {
    const pick = { winnerId: 'A' };
    for (const progression of ['LINEAR', 'DOUBLING']) {
      const barème = scoring({ progression });
      assert.ok(
        points(pick, aWins, 4, barème).points > points(pick, aWins, 1, barème).points,
        progression,
      );
    }
    const flat = scoring({ progression: 'FLAT' });
    assert.equal(points(pick, aWins, 4, flat).points, points(pick, aWins, 1, flat).points);
  });

  it('refuse un tour invalide', () => {
    assert.throws(() => points({ winnerId: 'A' }, aWins, 0), RangeError);
  });
});

describe('maxPredictionPoints', () => {
  it('vaut les points d’un pronostic parfait à chaque tour', () => {
    for (const progression of ['FLAT', 'LINEAR', 'DOUBLING']) {
      const barème = scoring({ progression, winnerPoints: 7, exactScoreBonus: 3 });
      for (let round = 1; round <= 10; round++) {
        assert.equal(
          maxPredictionPoints(barème, round),
          points({ winnerId: 'A', score: { A: 2, B: 1 } }, aWins, round, barème).points,
        );
      }
    }
  });

  it('n’est jamais dépassé, et les points ne sont jamais négatifs', () => {
    const predictions = [
      { winnerId: 'A' },
      { winnerId: 'B' },
      { winnerId: null },
      { winnerId: 'A', score: { A: 2, B: 1 } },
      { winnerId: 'A', score: { A: 2, B: 0 } },
      { winnerId: 'B', score: { A: 0, B: 2 } },
    ];
    const outcomes = [
      aWins,
      { winnerId: 'A' },
      { winnerId: 'B', score: { A: 0, B: 2 } },
      { winnerId: null },
    ];
    for (const progression of ['FLAT', 'LINEAR', 'DOUBLING']) {
      const barème = scoring({ progression });
      for (let round = 1; round <= 6; round++) {
        for (const prediction of predictions) {
          for (const outcome of outcomes) {
            const { points: total } = scorePrediction(barème, prediction, outcome, round);
            assert.ok(total >= 0 && total <= maxPredictionPoints(barème, round));
          }
        }
      }
    }
  });
});
