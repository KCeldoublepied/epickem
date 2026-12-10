// Noms des tours affichés sur la page publique d'un tournoi (#22).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { roundLabel, stageMatchesQuerySchema } from '../dist/index.js';

describe('roundLabel', () => {
  it('reconnaît la petite finale : match 2 du dernier tour d’une élimination simple', () => {
    assert.equal(roundLabel('SINGLE_ELIMINATION', null, 3, 0, 2), 'Petite finale');
    assert.equal(roundLabel('SINGLE_ELIMINATION', null, 3, 0, 1), 'Finale');
    assert.equal(roundLabel('DOUBLE_ELIMINATION', 'WINNERS', 3, 0, 2), 'Finale gagnants');
  });

  it('nomme les tours d’une élimination simple depuis la finale', () => {
    const labels = [3, 2, 1, 0].map((fromEnd) =>
      roundLabel('SINGLE_ELIMINATION', null, 4 - fromEnd, fromEnd),
    );
    assert.deepEqual(labels, ['Huitièmes de finale', 'Quarts de finale', 'Demi-finales', 'Finale']);
    assert.equal(roundLabel('SINGLE_ELIMINATION', null, 1, 5), 'Tour 1');
  });

  it('distingue les côtés d’une double élimination', () => {
    assert.equal(roundLabel('DOUBLE_ELIMINATION', 'WINNERS', 3, 0), 'Finale gagnants');
    assert.equal(roundLabel('DOUBLE_ELIMINATION', 'WINNERS', 1, 3), 'Tour gagnants 1');
    assert.equal(roundLabel('DOUBLE_ELIMINATION', 'LOSERS', 2, 2), 'Tour perdants 2');
    assert.equal(roundLabel('DOUBLE_ELIMINATION', 'LOSERS', 4, 0), 'Finale perdants');
    assert.equal(roundLabel('DOUBLE_ELIMINATION', 'GRAND_FINAL', 1, 1), 'Grande finale');
    assert.equal(roundLabel('DOUBLE_ELIMINATION', 'GRAND_FINAL', 2, 0), 'Grande finale (revanche)');
  });

  it('numérote les tours des poules et les rondes suisses', () => {
    assert.equal(roundLabel('ROUND_ROBIN', null, 2, 0), 'Tour 2');
    assert.equal(roundLabel('SWISS', null, 3, 1), 'Ronde 3');
  });
});

describe('stageMatchesQuerySchema', () => {
  it('accepte une poule facultative', () => {
    assert.deepEqual(stageMatchesQuerySchema.parse({}), {});
    assert.deepEqual(stageMatchesQuerySchema.parse({ group: ' A12 ' }), { group: 'A12' });
    assert.equal(stageMatchesQuerySchema.safeParse({ group: '' }).success, false);
  });
});
