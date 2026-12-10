// Double élimination (#27) : structure de l'arbre, exempts, et tournois joués jusqu'au bout.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { generateDoubleElimination, seededRandom } from '../dist/index.js';

const settings = (overrides = {}) => ({
  bestOf: 3,
  seeding: 'MANUAL',
  grandFinalReset: true,
  ...overrides,
});
const entrants = (count) =>
  Array.from({ length: count }, (_, index) => ({ id: `p${index + 1}`, seed: index + 1 }));
const key = ({ side, round, position }) => `${side}.${round}.${position}`;
const count = (state, side) => state.matches.filter((match) => match.side === side).length;

/**
 * Joue l'arbre comme le ferait l'API : `pick` choisit le vainqueur de chaque match prêt ; un
 * participant face à un exempt passe d'office. Renvoie les rencontres jouées, dans l'ordre.
 */
function play(state, pick) {
  const byKey = new Map(state.matches.map((match) => [key(match), match]));
  const place = (target, slot) => {
    if (!target) return;
    byKey.get(key(target)).slots[target.slot - 1] = slot;
  };
  const played = [];
  for (let progress = true; progress;) {
    progress = false;
    for (const match of state.matches) {
      if (match.winnerId !== null || match.done) continue;
      const [a, b] = match.slots;
      if (a.isBye && b.isBye) {
        place(match.winnerNext, { entrantId: null, isBye: true });
        match.done = true;
        progress = true;
      } else if ((a.isBye && b.entrantId) || (b.isBye && a.entrantId)) {
        const winner = a.isBye ? b : a;
        match.winnerId = winner.entrantId;
        place(match.winnerNext, { entrantId: winner.entrantId, isBye: false });
        place(match.loserNext, { entrantId: null, isBye: true });
        progress = true;
      } else if (a.entrantId && b.entrantId) {
        if (match.side === 'GRAND_FINAL' && match.round === 2) continue;
        const winner = pick(a.entrantId, b.entrantId);
        const loser = winner === a.entrantId ? b.entrantId : a.entrantId;
        match.winnerId = winner;
        played.push({ match: key(match), winner, loser });
        place(match.winnerNext, { entrantId: winner, isBye: false });
        place(match.loserNext, { entrantId: loser, isBye: false });
        // Revanche : seulement si le finaliste du tableau perdant gagne la première finale.
        if (match.side === 'GRAND_FINAL' && match.round === 1) {
          const reset = byKey.get('GRAND_FINAL.2.1');
          if (reset && winner === b.entrantId) {
            reset.slots = [
              { entrantId: a.entrantId, isBye: false },
              { entrantId: b.entrantId, isBye: false },
            ];
            const second = pick(a.entrantId, b.entrantId);
            reset.winnerId = second;
            played.push({
              match: 'GRAND_FINAL.2.1',
              winner: second,
              loser: second === a.entrantId ? b.entrantId : a.entrantId,
            });
          }
        }
        progress = true;
      }
    }
  }
  return played;
}

describe('generateDoubleElimination', () => {
  it('8 joueurs : 7 matchs gagnants, 6 perdants, grande finale et revanche', () => {
    const state = generateDoubleElimination(entrants(8), settings());
    assert.equal(state.size, 8);
    assert.equal(count(state, 'WINNERS'), 7);
    assert.equal(count(state, 'LOSERS'), 6);
    assert.equal(count(state, 'GRAND_FINAL'), 2);
    const without = generateDoubleElimination(entrants(8), settings({ grandFinalReset: false }));
    assert.equal(count(without, 'GRAND_FINAL'), 1);
  });

  it('chaque place après le premier tour reçoit exactement un qualifié', () => {
    for (const size of [2, 3, 4, 5, 8, 13, 16]) {
      const state = generateDoubleElimination(entrants(size), settings());
      const feeders = new Map();
      for (const match of state.matches) {
        for (const target of [match.winnerNext, match.loserNext]) {
          if (!target) continue;
          const slot = `${key(target)}#${target.slot}`;
          assert.ok(
            state.matches.some((other) => key(other) === key(target)),
            `${size} : ${slot} n'existe pas`,
          );
          feeders.set(slot, (feeders.get(slot) ?? 0) + 1);
        }
      }
      for (const match of state.matches) {
        if (
          (match.side === 'WINNERS' && match.round === 1) ||
          (match.side === 'GRAND_FINAL' && match.round === 2)
        )
          continue;
        for (const slot of [1, 2]) {
          assert.equal(
            feeders.get(`${key(match)}#${slot}`),
            1,
            `${size} : ${key(match)} place ${slot}`,
          );
        }
      }
    }
  });

  it('5 joueurs : les exempts passent d’office, jusque dans le tableau perdant', () => {
    const state = generateDoubleElimination(entrants(5), settings());
    const at = (side, round, position) =>
      state.matches.find((match) => key(match) === `${side}.${round}.${position}`);
    // Têtes de série 1, 2 et 3 exemptées au premier tour, donc déjà au deuxième.
    assert.deepEqual(
      at('WINNERS', 2, 1).slots.map((slot) => slot.entrantId),
      ['p1', null],
    );
    assert.deepEqual(
      at('WINNERS', 2, 2).slots.map((slot) => slot.entrantId),
      ['p2', 'p3'],
    );
    // Deux matchs d'exempts nourrissent le 2e match perdant du tour 1 : il est vide, et son
    // exempt passe au tour 2.
    assert.ok(at('LOSERS', 1, 2).slots.every((slot) => slot.isBye));
    assert.equal(at('LOSERS', 2, 2).slots[0].isBye, true);
  });

  it('2 joueurs : le perdant de la finale gagnante va directement en grande finale', () => {
    const state = generateDoubleElimination(entrants(2), settings());
    assert.equal(count(state, 'LOSERS'), 0);
    const [final] = state.matches;
    assert.deepEqual(final.loserNext, { side: 'GRAND_FINAL', round: 1, position: 1, slot: 2 });
  });

  it('se joue jusqu’au bout : chaque éliminé perd deux fois, sans revanche immédiate', () => {
    for (const size of [3, 4, 5, 6, 8, 11, 16]) {
      for (const seed of [1, 2, 3, 4, 5]) {
        const random = seededRandom(seed * 100 + size);
        const state = generateDoubleElimination(entrants(size), settings());
        const played = play(state, (a, b) => (random() < 0.5 ? a : b));

        const losses = new Map();
        for (const { loser } of played) losses.set(loser, (losses.get(loser) ?? 0) + 1);
        const finals = state.matches.filter((match) => match.side === 'GRAND_FINAL');
        const champion = finals[1]?.winnerId ?? finals[0].winnerId;
        assert.ok(champion, `${size}/${seed} : pas de champion`);
        for (const { id } of entrants(size)) {
          const lost = losses.get(id) ?? 0;
          if (id === champion)
            assert.ok(lost <= 1, `${size}/${seed} : le champion a perdu ${lost} fois`);
          else assert.equal(lost, 2, `${size}/${seed} : ${id} a perdu ${lost} fois`);
        }

        // Deux joueurs qui viennent de s'affronter ne se retrouvent pas au match suivant de
        // l'un d'eux dans le tableau perdant. Inévitable à moins de 8 : il n'y a pas assez de
        // monde ; et les exempts déséquilibrent l'arbre.
        if (size < 8 || size !== state.size) continue;
        const lastOpponent = new Map();
        for (const { match, winner, loser } of played) {
          if (match.startsWith('LOSERS')) {
            assert.notEqual(
              lastOpponent.get(winner),
              loser,
              `${size}/${seed} : revanche en ${match}`,
            );
          }
          lastOpponent.set(winner, loser);
          lastOpponent.set(loser, winner);
        }
      }
    }
  });

  it('applique le format de la grande finale et refuse ce qu’il ne gère pas encore', () => {
    const state = generateDoubleElimination(entrants(4), settings({ finalBestOf: 5 }));
    assert.deepEqual(
      state.matches
        .map((match) => [match.side, match.bestOf])
        .filter(([side]) => side === 'GRAND_FINAL'),
      [
        ['GRAND_FINAL', 5],
        ['GRAND_FINAL', 5],
      ],
    );
    assert.throws(
      () => generateDoubleElimination(entrants(4), settings({ qualifiers: 2 })),
      RangeError,
    );
    assert.throws(
      () => generateDoubleElimination(entrants(4), settings({ seeding: 'CROSS_GROUPS' })),
      RangeError,
    );
  });
});
