import { z } from 'zod';

/**
 * Barème des pronostics d'un tournoi (`Tournament.scoring`).
 *
 * Un pronostic sur un match rapporte :
 * - `winnerPoints` si le vainqueur est le bon ;
 * - `exactScoreBonus` en plus si le score exact est aussi le bon ;
 * - le tout multiplié selon le tour, pour qu'une finale rapporte plus qu'un premier tour.
 *
 * Le calcul lui-même est dans @epickem/tournament-engine (`scorePrediction`).
 */

/** Façon dont les points augmentent d'un tour à l'autre. */
export const SCORING_PROGRESSIONS = ['FLAT', 'LINEAR', 'DOUBLING'] as const;
export type ScoringProgression = (typeof SCORING_PROGRESSIONS)[number];

export const SCORING_PROGRESSION_LABELS: Record<ScoringProgression, string> = {
  FLAT: 'Les mêmes à chaque tour (×1)',
  LINEAR: 'Un cran de plus à chaque tour (×1, ×2, ×3…)',
  DOUBLING: 'Doublés à chaque tour (×1, ×2, ×4…)',
};

/** Résolution d'un pronostic (énumération ResolutionStatus du modèle de données). */
export const RESOLUTION_STATUSES = ['PENDING', 'CORRECT', 'PARTIAL', 'WRONG', 'VOID'] as const;
export type ResolutionStatus = (typeof RESOLUTION_STATUSES)[number];

export const RESOLUTION_STATUS_LABELS: Record<ResolutionStatus, string> = {
  PENDING: 'En attente du résultat',
  CORRECT: 'Bon pronostic',
  PARTIAL: 'Bon vainqueur, mauvais score',
  WRONG: 'Mauvais vainqueur',
  VOID: 'Annulé',
};

const NUMBER_ERROR = 'Nombre entier attendu.';
const points = (min: number, max: number) => {
  const message = `Nombre entier de ${min} à ${max}.`;
  return z.int(NUMBER_ERROR).min(min, message).max(max, message);
};

/**
 * Barème validé. Chaque champ absent prend sa valeur par défaut : la colonne vaut `{}` en base
 * tant que l'organisateur n'a rien changé, et `scoringSchema.parse({})` donne le barème par défaut.
 */
export const scoringSchema = z
  .object({
    /** Points pour le bon vainqueur, au premier tour. */
    winnerPoints: points(1, 1000).default(10),
    /** Points ajoutés quand le score exact est aussi le bon, au premier tour. */
    exactScoreBonus: points(0, 1000).default(5),
    progression: z.enum(SCORING_PROGRESSIONS, { error: 'Progression inconnue.' }).default('LINEAR'),
  })
  .prefault({});

export type Scoring = z.infer<typeof scoringSchema>;

/** Barème appliqué quand l'organisateur n'a rien réglé. */
export const DEFAULT_SCORING: Scoring = scoringSchema.parse({});
