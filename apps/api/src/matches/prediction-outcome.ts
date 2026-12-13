/** Résultat d'un pronostic de match, une fois le match joué (#17). */
export type PredictionOutcome = 'CORRECT' | 'PARTIAL' | 'WRONG';

/**
 * Bon vainqueur : CORRECT, ou PARTIAL si un score exact était pronostiqué et qu'il est faux.
 * Mauvais vainqueur, ou aucun : WRONG. Les points qui en découlent relèvent du barème (#19).
 *
 * @param predictedScore `{ "<participantId>": 2, "<participantId>": 1 }`, comme en base.
 * @param scores Manches gagnées par participant.
 */
export function predictionOutcome(
  prediction: { predictedWinnerId: string | null; predictedScore: unknown },
  result: { winnerId: string; scores: Record<string, number> },
): PredictionOutcome {
  if (prediction.predictedWinnerId !== result.winnerId) return 'WRONG';
  const predicted = prediction.predictedScore;
  if (predicted === null || typeof predicted !== 'object') return 'CORRECT';
  const exact = Object.entries(result.scores).every(
    ([participantId, score]) => (predicted as Record<string, unknown>)[participantId] === score,
  );
  return exact ? 'CORRECT' : 'PARTIAL';
}
