/**
 * Ronde suisse (#29) : à chaque ronde, les participants de même niveau se rencontrent, sans
 * jamais rejouer un adversaire. Le classement se départage au Buchholz (voir tableStandings).
 */

import type { StageInput } from '@epickem/shared';

import { orderEntrants, type RandomSource } from './seeding';
import { type StandingMatch, tableStandings } from './standings';
import type { Entrant } from './types';

export type SwissSettings = Extract<StageInput, { format: 'SWISS' }>['settings'];

export interface SwissPairing {
  /** Rencontres de la ronde, la mieux classée en place 1. */
  pairs: [string, string][];
  /** Participant exempté (nombre impair) : il marque une victoire sans jouer. */
  bye: string | null;
}

const met = (a: string, b: string) => [a, b].sort().join('|');

/**
 * Appariement en profondeur : chacun affronte le mieux classé encore libre qu'il n'a pas déjà
 * rencontré ; en cas d'impasse, on revient en arrière.
 *
 * shortcut: recherche exhaustive, très rapide en pratique (les impasses sont rares) mais
 * exponentielle au pire ; passer à un couplage maximal pondéré si des centaines de joueurs
 * jouent plus de rondes que la théorie ne le permet.
 */
function pairUp(order: readonly string[], history: ReadonlySet<string>): [string, string][] | null {
  const [first, ...rest] = order;
  if (first === undefined) return [];
  for (let i = 0; i < rest.length; i++) {
    const other = rest[i] as string;
    if (history.has(met(first, other))) continue;
    const others = pairUp([...rest.slice(0, i), ...rest.slice(i + 1)], history);
    if (others) return [[first, other], ...others];
  }
  return null;
}

/**
 * Ronde suivante d'une ronde suisse, d'après les matchs déjà joués (vides pour la première).
 *
 * - Première ronde : d'après le seeding, la première moitié contre la seconde (1 contre n/2 + 1).
 * - Rondes suivantes : par points, puis par tête de série ; chacun contre le mieux classé libre
 *   qu'il n'a jamais affronté.
 * - Nombre impair : le moins bien classé qui n'a pas encore été exempté passe la ronde.
 */
export function pairSwissRound(
  entrants: readonly Entrant[],
  played: readonly StandingMatch[],
  settings: Pick<SwissSettings, 'seeding'>,
  random: RandomSource = Math.random,
): SwissPairing {
  const { seeding } = settings;
  if (seeding !== 'MANUAL' && seeding !== 'RANDOM') {
    throw new RangeError(`Le placement « ${seeding} » n'est pas encore géré (#31).`);
  }
  const seeded = orderEntrants(entrants, seeding, random).map(({ id }) => id);

  const history = new Set<string>();
  const exempted = new Set<string>();
  for (const match of played) {
    const ids = match.slots.flatMap((slot) => slot.participantId ?? []);
    if (ids.length === 2) history.add(met(ids[0] as string, ids[1] as string));
    if (ids.length === 1 && match.slots.some((slot) => slot.isBye)) exempted.add(ids[0] as string);
  }

  // Classement courant : par points, puis par tête de série (tri stable).
  const points = new Map(tableStandings(played).map((row) => [row.participantId, row.points]));
  const ranking = [...seeded].sort((a, b) => (points.get(b) ?? 0) - (points.get(a) ?? 0));

  let bye: string | null = null;
  if (ranking.length % 2 === 1) {
    bye = [...ranking].reverse().find((id) => !exempted.has(id)) ?? (ranking.at(-1) as string);
  }
  const playing = ranking.filter((id) => id !== bye);

  // Première ronde : 1 contre n/2 + 1, 2 contre n/2 + 2…, pour éviter les chocs entre favoris.
  const half = playing.length / 2;
  const order =
    played.length === 0
      ? playing.slice(0, half).flatMap((id, index) => [id, playing[half + index] as string])
      : playing;

  const pairs = pairUp(order, history);
  if (!pairs) {
    throw new RangeError(
      'Plus d’appariement possible sans revoir un adversaire : la ronde suisse compte trop de rondes pour ses participants.',
    );
  }
  return { pairs, bye };
}
