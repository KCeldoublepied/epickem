/**
 * Outils communs aux arbres à élimination (simple et double) : recherche d'un match, places
 * vides ou exemptes, qualification d'un vainqueur. Module interne, non exporté par le package.
 */

import type { Seeding } from '@epickem/shared';

import type { SeedingMode } from './seeding';
import type { BracketMatch, BracketSlot, Entrant, MatchRef } from './types';

/** Côté de l'arbre d'une référence de match, null en élimination simple. */
const sideOf = (ref: MatchRef): string | null =>
  'side' in ref && typeof ref.side === 'string' ? ref.side : null;

/**
 * Match désigné par son tour et sa position dans le tour, et en double élimination par son
 * côté de l'arbre : le tour 2 du tableau gagnant et celui du tableau perdant ont chacun un
 * match en position 1.
 */
export function findMatch<M extends BracketMatch>(matches: readonly M[], ref: MatchRef): M {
  const match = matches.find(
    (m) => m.round === ref.round && m.position === ref.position && sideOf(m) === sideOf(ref),
  );
  if (!match) {
    const side = sideOf(ref);
    throw new RangeError(
      `Match introuvable : ${side ? `${side}, ` : ''}tour ${ref.round}, position ${ref.position}.`,
    );
  }
  return match;
}

/** Inscrit le vainqueur d'un match et le place dans le match suivant. */
export function declareWinner(
  matches: readonly BracketMatch[],
  match: BracketMatch,
  winnerId: string,
): void {
  match.winnerId = winnerId;
  if (match.winnerNext) {
    const { slots } = findMatch(matches, match.winnerNext);
    slots[match.winnerNext.slot === 1 ? 0 : 1].entrantId = winnerId;
  }
}

export const emptySlot = (): BracketSlot => ({ entrantId: null, isBye: false });
export const slotOf = (entrant: Entrant | null): BracketSlot =>
  entrant ? { entrantId: entrant.id, isBye: false } : { entrantId: null, isBye: true };

/**
 * Refuse les réglages qu'un arbre ne sait pas encore générer : qualifiés pour une phase
 * suivante, placement d'après une autre phase (#31).
 */
export function supportedSeeding(
  settings: { qualifiers?: number; seeding: Seeding },
  formatLabel: string,
): SeedingMode {
  if (settings.qualifiers !== undefined) {
    throw new RangeError(
      `Une phase à ${formatLabel} avec des qualifiés pour la phase suivante ` +
        "n'est pas encore gérée (#31).",
    );
  }
  const { seeding } = settings;
  if (seeding !== 'MANUAL' && seeding !== 'RANDOM') {
    throw new RangeError(`Le placement « ${seeding} » n'est pas encore géré (#31).`);
  }
  return seeding;
}
