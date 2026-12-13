// Pronostics (#18) : règle de fermeture et saisie.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { isPredictionLocked, predictionInputSchema, predictionLockAt } from '../dist/index.js';

const now = new Date('2026-12-13T14:00:00Z');
const match = (overrides = {}) => ({
  status: 'SCHEDULED',
  predictionsLockAt: null,
  scheduledAt: null,
  ...overrides,
});

describe('isPredictionLocked', () => {
  it('ouvert tant que le match est programmé, sans heure de fermeture', () => {
    assert.equal(isPredictionLocked(match(), now), false);
  });

  it('fermé dès que le match n’est plus programmé', () => {
    for (const status of ['LIVE', 'COMPLETED', 'CANCELLED']) {
      assert.equal(isPredictionLocked(match({ status }), now), true, status);
    }
  });

  it('fermé à l’heure prévue du match, sur l’horloge donnée', () => {
    assert.equal(isPredictionLocked(match({ scheduledAt: '2026-12-13T14:00:01Z' }), now), false);
    assert.equal(isPredictionLocked(match({ scheduledAt: '2026-12-13T14:00:00Z' }), now), true);
  });

  it('l’heure de fermeture explicite passe avant l’heure du match', () => {
    const later = match({
      predictionsLockAt: '2026-12-13T13:00:00Z',
      scheduledAt: '2026-12-13T15:00:00Z',
    });
    assert.equal(isPredictionLocked(later, now), true);
    assert.equal(predictionLockAt(later), '2026-12-13T13:00:00.000Z');
    assert.equal(predictionLockAt(match()), null);
  });
});

describe('predictionInputSchema', () => {
  const winnerId = '3f1c2a4e-1b2c-4d5e-8f90-a1b2c3d4e5f6';

  it('score exact facultatif', () => {
    assert.deepEqual(predictionInputSchema.parse({ winnerId }), { winnerId, loserScore: null });
    assert.deepEqual(predictionInputSchema.parse({ winnerId, loserScore: 1 }), {
      winnerId,
      loserScore: 1,
    });
  });

  it('refuse un vainqueur absent ou un score négatif', () => {
    assert.equal(predictionInputSchema.safeParse({}).success, false);
    assert.equal(predictionInputSchema.safeParse({ winnerId, loserScore: -1 }).success, false);
    assert.equal(predictionInputSchema.safeParse({ winnerId, loserScore: 1.5 }).success, false);
  });
});
