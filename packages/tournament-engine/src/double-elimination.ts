/**
 * Génération d'un arbre à double élimination (#27) : tableau gagnant, tableau perdant et grande
 * finale. Comme en simple, seul le premier tour connaît ses participants ; les exempts sont
 * résolus dès la génération, y compris leurs suites dans le tableau perdant.
 */

import type { BracketSide } from '@epickem/shared';

import { placeEntrants } from './placement';
import { orderEntrants, type RandomSource } from './seeding';
import type {
  BracketMatch,
  BracketSlot,
  DoubleEliminationSettings,
  DoubleEliminationState,
  Entrant,
  MatchRef,
  SlotRef,
} from './types';

const key = ({ side, round, position }: MatchRef) => `${side ?? ''}.${round}.${position}`;
const ref = (side: BracketSide, round: number, position: number, slot: 1 | 2): SlotRef => ({
  side,
  round,
  position,
  slot,
});
/** Place d'un qualifié quand deux matchs alimentent le même : l'impair en 1, le pair en 2. */
const half = (position: number): 1 | 2 => (position % 2 === 1 ? 1 : 2);

const empty = (): BracketSlot => ({ entrantId: null, isBye: false });
const bye = (): BracketSlot => ({ entrantId: null, isBye: true });

/**
 * Génère l'arbre d'une phase à double élimination, quel que soit le nombre de participants.
 *
 * Pour un arbre de taille N = 2^k :
 * - tableau gagnant : k tours, comme en élimination simple ;
 * - tableau perdant : 2(k − 1) tours. Les tours impairs opposent les survivants entre eux (le
 *   premier, les perdants du premier tour gagnant) ; les tours pairs opposent ces survivants
 *   (place 1) aux perdants du tour gagnant suivant (place 2) ;
 * - grande finale : vainqueur du tableau gagnant (place 1) contre celui du tableau perdant
 *   (place 2). Avec `grandFinalReset`, une revanche (tour 2) se joue si le second gagne :
 *   elle n'a pas de lien d'entrée, c'est à l'API de la remplir.
 *
 * Les perdants du tableau gagnant arrivent dans le tableau perdant en ordre inversé un tour sur
 * deux : deux participants qui viennent de s'affronter ne se retrouvent pas aussitôt.
 */
export function generateDoubleElimination(
  entrants: readonly Entrant[],
  settings: DoubleEliminationSettings,
  random: RandomSource = Math.random,
): DoubleEliminationState {
  if (settings.qualifiers !== undefined) {
    throw new RangeError(
      'Une phase à double élimination avec des qualifiés pour la phase suivante ' +
        "n'est pas encore gérée (#31).",
    );
  }
  const { seeding, bestOf } = settings;
  if (seeding !== 'MANUAL' && seeding !== 'RANDOM') {
    throw new RangeError(`Le placement « ${seeding} » n'est pas encore géré (#31).`);
  }

  const places = placeEntrants(orderEntrants(entrants, seeding, random));
  const size = places.length;
  const rounds = Math.log2(size);
  const matches: BracketMatch[] = [];
  const add = (match: Omit<BracketMatch, 'slots' | 'winnerId'>) =>
    matches.push({ ...match, slots: [empty(), empty()], winnerId: null });

  // Tableau gagnant.
  for (let round = 1; round <= rounds; round++) {
    const count = size / 2 ** round;
    for (let position = 1; position <= count; position++) {
      add({
        side: 'WINNERS',
        round,
        position,
        bestOf,
        winnerNext:
          round < rounds
            ? ref('WINNERS', round + 1, Math.ceil(position / 2), half(position))
            : ref('GRAND_FINAL', 1, 1, 1),
        loserNext:
          rounds === 1
            ? ref('GRAND_FINAL', 1, 1, 2)
            : round === 1
              ? ref('LOSERS', 1, Math.ceil(position / 2), half(position))
              : // Tour pair du tableau perdant ; ordre inversé quand le tour gagnant est pair.
                ref(
                  'LOSERS',
                  2 * (round - 1),
                  round % 2 === 0 ? count + 1 - position : position,
                  2,
                ),
      });
    }
  }

  // Tableau perdant.
  const losersRounds = 2 * (rounds - 1);
  for (let round = 1; round <= losersRounds; round++) {
    const count = size / 2 ** (Math.ceil(round / 2) + 1);
    for (let position = 1; position <= count; position++) {
      add({
        side: 'LOSERS',
        round,
        position,
        bestOf,
        winnerNext:
          round === losersRounds
            ? ref('GRAND_FINAL', 1, 1, 2)
            : round % 2 === 1
              ? ref('LOSERS', round + 1, position, 1)
              : ref('LOSERS', round + 1, Math.ceil(position / 2), half(position)),
        loserNext: null,
      });
    }
  }

  // Grande finale, puis sa revanche éventuelle.
  const finalBestOf = settings.finalBestOf ?? bestOf;
  add({
    side: 'GRAND_FINAL',
    round: 1,
    position: 1,
    bestOf: finalBestOf,
    winnerNext: null,
    loserNext: null,
  });
  if (settings.grandFinalReset) {
    add({
      side: 'GRAND_FINAL',
      round: 2,
      position: 1,
      bestOf: finalBestOf,
      winnerNext: null,
      loserNext: null,
    });
  }

  const byKey = new Map(matches.map((match) => [key(match), match]));
  const place = (target: SlotRef | null, slot: BracketSlot) => {
    const match = target && byKey.get(key(target));
    if (match) match.slots[target.slot - 1] = slot;
  };

  // Premier tour : les places 1 et 2 forment le match 1, 3 et 4 le match 2, etc.
  matches
    .filter((match) => match.side === 'WINNERS' && match.round === 1)
    .forEach((match) => {
      const a = places[2 * match.position - 2] ?? null;
      const b = places[2 * match.position - 1] ?? null;
      match.slots = [
        a ? { entrantId: a.id, isBye: false } : bye(),
        b ? { entrantId: b.id, isBye: false } : bye(),
      ];
    });

  // Exempts : un participant face à un exempt passe d'office ; deux exempts face à face
  // laissent un exempt plus loin. On recommence tant que quelque chose avance.
  const settled = new Set<BracketMatch>();
  for (let changed = true; changed;) {
    changed = false;
    for (const match of matches) {
      if (settled.has(match)) continue;
      const [a, b] = match.slots;
      if (a.isBye && b.isBye) {
        place(match.winnerNext, bye());
        place(match.loserNext, bye());
      } else if ((a.isBye && b.entrantId) || (b.isBye && a.entrantId)) {
        const winner = a.isBye ? b : a;
        match.winnerId = winner.entrantId;
        place(match.winnerNext, { entrantId: winner.entrantId, isBye: false });
        place(match.loserNext, bye());
      } else {
        continue;
      }
      settled.add(match);
      changed = true;
    }
  }

  return { size, rounds, matches };
}
