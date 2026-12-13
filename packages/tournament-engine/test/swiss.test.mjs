// Ronde suisse (#29) : appariements sans revanche, exempts, et tournois simulés.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { pairSwissRound, seededRandom, tableStandings } from '../dist/index.js';

const entrants = (count) =>
  Array.from({ length: count }, (_, index) => ({ id: `p${index + 1}`, seed: index + 1 }));
const manual = { seeding: 'MANUAL' };
let next = 0;

/** Matchs d'une ronde jouée : `pick` désigne le vainqueur ; l'exempt gagne d'office. */
function play({ pairs, bye }, pick) {
  const matches = pairs.map(([a, b]) => {
    const winner = pick(a, b);
    return {
      id: `m${next++}`,
      status: 'COMPLETED',
      winnerNextMatchId: null,
      loserNextMatchId: null,
      slots: [
        { participantId: a, score: winner === a ? 2 : 0, isWinner: winner === a },
        { participantId: b, score: winner === b ? 2 : 0, isWinner: winner === b },
      ],
    };
  });
  if (bye) {
    matches.push({
      id: `m${next++}`,
      status: 'COMPLETED',
      winnerNextMatchId: null,
      loserNextMatchId: null,
      slots: [
        { participantId: bye, score: null, isWinner: true },
        { participantId: null, score: null, isWinner: null, isBye: true },
      ],
    });
  }
  return matches;
}

describe('pairSwissRound', () => {
  it('première ronde : la première moitié contre la seconde', () => {
    assert.deepEqual(pairSwissRound(entrants(8), [], manual), {
      pairs: [
        ['p1', 'p5'],
        ['p2', 'p6'],
        ['p3', 'p7'],
        ['p4', 'p8'],
      ],
      bye: null,
    });
  });

  it('nombre impair : la dernière tête de série est exemptée', () => {
    assert.deepEqual(pairSwissRound(entrants(5), [], manual), {
      pairs: [
        ['p1', 'p3'],
        ['p2', 'p4'],
      ],
      bye: 'p5',
    });
  });

  it('l’exempt compte comme une victoire au classement', () => {
    const matches = play(pairSwissRound(entrants(3), [], manual), (a) => a);
    const rows = tableStandings(matches);
    assert.deepEqual(
      rows.map((row) => [row.participantId, row.points]),
      [
        ['p1', 3],
        ['p3', 3],
        ['p2', 0],
      ],
    );
  });

  it('se joue en entier : jamais deux fois le même adversaire ni deux exemptions', () => {
    for (const size of [6, 8, 9, 13, 16]) {
      for (const seed of [1, 2, 3]) {
        const random = seededRandom(size * 10 + seed);
        const rounds = Math.min(5, size - 1);
        const played = [];
        for (let round = 1; round <= rounds; round++) {
          const pairing = pairSwissRound(entrants(size), played, manual);
          assert.equal(pairing.pairs.length, Math.floor(size / 2));
          played.push(...play(pairing, (a, b) => (random() < 0.5 ? a : b)));
        }
        const pairs = played
          .map((match) => match.slots.flatMap((slot) => slot.participantId ?? []))
          .filter((ids) => ids.length === 2)
          .map((ids) => ids.sort().join('-'));
        assert.equal(new Set(pairs).size, pairs.length, `${size}/${seed} : un adversaire revu`);
        const byes = played
          .filter((match) => match.slots.some((slot) => slot.isBye))
          .map((match) => match.slots[0].participantId);
        assert.equal(new Set(byes).size, byes.length, `${size}/${seed} : deux exemptions`);
      }
    }
  });

  it('apparie les participants de même niveau', () => {
    // Ronde 1 gagnée par les têtes de série : la ronde 2 oppose vainqueurs et perdants entre eux.
    const first = play(pairSwissRound(entrants(8), [], manual), (a) => a);
    const { pairs } = pairSwissRound(entrants(8), first, manual);
    const winners = new Set(['p1', 'p2', 'p3', 'p4']);
    for (const [a, b] of pairs) assert.equal(winners.has(a), winners.has(b), `${a} contre ${b}`);
  });

  it('refuse quand il ne reste plus d’adversaire inédit', () => {
    let played = [];
    for (let round = 1; round <= 3; round++) {
      played = [...played, ...play(pairSwissRound(entrants(4), played, manual), (a) => a)];
    }
    assert.throws(() => pairSwissRound(entrants(4), played, manual), RangeError);
  });
});
