import { describe, expect, it } from 'vitest';
import { predictionOutcome } from './prediction-outcome';

const result = { winnerId: 'a', scores: { a: 2, b: 1 } };

describe('predictionOutcome', () => {
  it('bon vainqueur sans score pronostiqué : correct', () => {
    expect(predictionOutcome({ predictedWinnerId: 'a', predictedScore: null }, result)).toBe(
      'CORRECT',
    );
  });

  it('bon vainqueur et score exact : correct ; score faux : partiel', () => {
    expect(
      predictionOutcome({ predictedWinnerId: 'a', predictedScore: { a: 2, b: 1 } }, result),
    ).toBe('CORRECT');
    expect(
      predictionOutcome({ predictedWinnerId: 'a', predictedScore: { a: 2, b: 0 } }, result),
    ).toBe('PARTIAL');
  });

  it('mauvais vainqueur ou aucun : faux, même avec le bon score', () => {
    expect(
      predictionOutcome({ predictedWinnerId: 'b', predictedScore: { a: 2, b: 1 } }, result),
    ).toBe('WRONG');
    expect(predictionOutcome({ predictedWinnerId: null, predictedScore: null }, result)).toBe(
      'WRONG',
    );
  });

  it('un score mal formé en base compte comme faux, sans planter', () => {
    expect(predictionOutcome({ predictedWinnerId: 'a', predictedScore: { a: '2' } }, result)).toBe(
      'PARTIAL',
    );
  });
});
