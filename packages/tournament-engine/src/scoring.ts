/**
 * Calcul des points d'un pronostic de match, selon le barème du tournoi (#19).
 *
 * Fonctions pures : l'API leur passe le barème, le pronostic, le résultat et le tour, puis
 * enregistre le statut et les points (`Prediction.status`, `Prediction.pointsAwarded`,
 * `PointsEntry`). Rien ici ne lit l'heure ni la base.
 */

import type { ResolutionStatus, Scoring, ScoringProgression } from '@epickem/shared';

/** Score d'un match en duel : manches gagnées par participant, { "<participantId>": 2, … }. */
export type MatchScore = Record<string, number>;

/** Ce que le spectateur a pronostiqué (`Prediction`). */
export interface MatchPrediction {
  /** Vainqueur choisi ; null si le participant a disparu entre-temps (donnée manquante). */
  winnerId: string | null;
  /** Score exact choisi ; absent si le spectateur n'a donné que le vainqueur. */
  score?: MatchScore | null;
}

/** Résultat officiel du match. */
export interface MatchOutcome {
  /** Vainqueur ; null si le match est annulé ou n'a pas de vainqueur. */
  winnerId: string | null;
  /** Score final ; absent s'il n'est pas connu (forfait, résultat saisi sans score…). */
  score?: MatchScore | null;
}

/** Résolution d'un pronostic, avec le détail des points pour l'affichage. */
export interface PredictionResult {
  status: Exclude<ResolutionStatus, 'PENDING'>;
  /** Total attribué : (vainqueur + bonus) × multiplicateur du tour. */
  points: number;
  /** Points du vainqueur, avant multiplicateur (0 si le vainqueur est faux). */
  winnerPoints: number;
  /** Bonus du score exact, avant multiplicateur (0 s'il n'est pas gagné). */
  exactScoreBonus: number;
  multiplier: number;
}

function assertRound(round: number): void {
  if (!Number.isInteger(round) || round < 1) {
    throw new RangeError(`Tour invalide : ${round}. Un tour est un entier à partir de 1.`);
  }
}

/**
 * Multiplicateur des points au tour `round` (à partir de 1).
 * FLAT : 1, 1, 1… ; LINEAR : 1, 2, 3… ; DOUBLING : 1, 2, 4, 8…
 */
export function roundMultiplier(progression: ScoringProgression, round: number): number {
  assertRound(round);
  switch (progression) {
    case 'FLAT':
      return 1;
    case 'LINEAR':
      return round;
    case 'DOUBLING':
      return 2 ** (round - 1);
  }
}

/** Points d'un pronostic parfait au tour `round` : ce qu'un match « vaut » au plus. */
export function maxPredictionPoints(scoring: Scoring, round: number): number {
  return (
    (scoring.winnerPoints + scoring.exactScoreBonus) * roundMultiplier(scoring.progression, round)
  );
}

/** Vrai si les deux scores donnent les mêmes manches aux mêmes participants. */
export function sameScore(a: MatchScore, b: MatchScore): boolean {
  const ids = Object.keys(a);
  return (
    ids.length === Object.keys(b).length &&
    ids.every((id) => Object.hasOwn(b, id) && a[id] === b[id])
  );
}

/**
 * Résout un pronostic de match.
 *
 * - Match annulé, ou vainqueur pronostiqué disparu : VOID, 0 point.
 * - Mauvais vainqueur : WRONG, 0 point, même si le score était « presque » bon.
 * - Bon vainqueur et bon score : CORRECT, vainqueur + bonus.
 * - Bon vainqueur, mauvais score : PARTIAL, vainqueur seulement.
 * - Bon vainqueur sans score pronostiqué, ou score final inconnu : CORRECT, vainqueur seulement.
 *
 * `round` est le tour du match dans sa phase (`Match.round`).
 */
export function scorePrediction(
  scoring: Scoring,
  prediction: MatchPrediction,
  outcome: MatchOutcome,
  round: number,
): PredictionResult {
  const multiplier = roundMultiplier(scoring.progression, round);
  const result = (
    status: PredictionResult['status'],
    winnerPoints = 0,
    exactScoreBonus = 0,
  ): PredictionResult => ({
    status,
    points: (winnerPoints + exactScoreBonus) * multiplier,
    winnerPoints,
    exactScoreBonus,
    multiplier,
  });

  if (outcome.winnerId === null || prediction.winnerId === null) return result('VOID');
  if (prediction.winnerId !== outcome.winnerId) return result('WRONG');

  if (!prediction.score || !outcome.score) return result('CORRECT', scoring.winnerPoints);
  if (sameScore(prediction.score, outcome.score)) {
    return result('CORRECT', scoring.winnerPoints, scoring.exactScoreBonus);
  }
  return result('PARTIAL', scoring.winnerPoints);
}
