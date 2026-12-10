/**
 * Poules en round robin (#28) : répartition en poules, puis calendrier où chacun rencontre
 * tous les autres de sa poule, une fois par manche (aller, retour…).
 */

import type { StageInput } from '@epickem/shared';

import { orderEntrants, type RandomSource } from './seeding';
import type { Entrant } from './types';

export type RoundRobinSettings = Extract<StageInput, { format: 'ROUND_ROBIN' }>['settings'];

/** Match de poule : pas d'exempt ni de suivant, seulement deux participants. */
export interface GroupMatch {
  /** Poule : "A", "B"… */
  group: string;
  /** Journée, à partir de 1 : chacun joue au plus un match par journée. */
  round: number;
  position: number;
  bestOf: number;
  slots: [string, string];
}

export interface RoundRobinState {
  groups: { label: string; entrantIds: string[] }[];
  matches: GroupMatch[];
}

/** Nom d'une poule : A à Z, puis AA, AB… */
export function groupLabel(index: number): string {
  const letter = String.fromCharCode(65 + (index % 26));
  return index < 26 ? letter : groupLabel(Math.floor(index / 26) - 1) + letter;
}

/**
 * Journées d'une poule par la méthode du cercle : le premier reste en place, les autres
 * tournent d'un cran à chaque journée. Avec un nombre impair, un exempt fictif complète la
 * ronde : son adversaire ne joue pas cette journée-là.
 */
function circle(ids: readonly string[]): [string, string][][] {
  const list: (string | null)[] = ids.length % 2 === 0 ? [...ids] : [...ids, null];
  const size = list.length;
  const rounds: [string, string][][] = [];
  for (let round = 0; round < size - 1; round++) {
    const pairs: [string, string][] = [];
    for (let i = 0; i < size / 2; i++) {
      const a = list[i];
      const b = list[size - 1 - i];
      if (!a || !b) continue;
      // Alterne la place 1 (« domicile ») d'une journée à l'autre.
      pairs.push((round + i) % 2 === 0 ? [a, b] : [b, a]);
    }
    rounds.push(pairs);
    list.splice(1, 0, list.pop() as string | null);
  }
  return rounds;
}

/**
 * Génère les poules et leur calendrier.
 *
 * - Répartition en serpentin d'après le seeding : têtes de série 1, 2, 3… dans les poules A, B,
 *   C…, puis en sens inverse ; les meilleurs sont ainsi répartis.
 * - Chaque paire se rencontre `legs` fois ; au retour, les places sont inversées.
 */
export function generateRoundRobin(
  entrants: readonly Entrant[],
  settings: RoundRobinSettings,
  random: RandomSource = Math.random,
): RoundRobinState {
  if (settings.qualifiers !== undefined) {
    throw new RangeError(
      'Des poules qui qualifient pour une phase suivante ne sont pas encore gérées (#31).',
    );
  }
  const { seeding, groupCount, legs, bestOf } = settings;
  if (seeding !== 'MANUAL' && seeding !== 'RANDOM') {
    throw new RangeError(`Le placement « ${seeding} » n'est pas encore géré (#31).`);
  }
  if (entrants.length < 2 * groupCount) {
    throw new RangeError(
      `Il faut au moins 2 participants par poule : ${entrants.length} pour ${groupCount} poules.`,
    );
  }

  const ordered = orderEntrants(entrants, seeding, random);
  const groups = Array.from({ length: groupCount }, (_, index) => ({
    label: groupLabel(index),
    entrantIds: [] as string[],
  }));
  ordered.forEach(({ id }, index) => {
    const lap = Math.floor(index / groupCount);
    const column = index % groupCount;
    groups[lap % 2 === 0 ? column : groupCount - 1 - column]?.entrantIds.push(id);
  });

  const matches: GroupMatch[] = [];
  for (const { label, entrantIds } of groups) {
    const rounds = circle(entrantIds);
    for (let leg = 0; leg < legs; leg++) {
      rounds.forEach((pairs, index) => {
        pairs.forEach(([a, b], position) =>
          matches.push({
            group: label,
            round: leg * rounds.length + index + 1,
            position: position + 1,
            bestOf,
            slots: leg % 2 === 0 ? [a, b] : [b, a],
          }),
        );
      });
    }
  }
  return { groups, matches };
}
