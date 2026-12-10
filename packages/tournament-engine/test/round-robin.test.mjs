// Poules en round robin (#28) : calendrier, répartition et départage.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { generateRoundRobin, groupLabel, tableStandings } from '../dist/index.js';

const settings = (overrides = {}) => ({
  bestOf: 3,
  seeding: 'MANUAL',
  groupCount: 1,
  legs: 1,
  pointsWin: 3,
  pointsDraw: 1,
  pointsLoss: 0,
  tieBreaker: 'HEAD_TO_HEAD',
  ...overrides,
});
const entrants = (count) =>
  Array.from({ length: count }, (_, index) => ({ id: `p${index + 1}`, seed: index + 1 }));
const pair = ([a, b]) => [a, b].sort().join('-');

/** Chaque paire de la poule une fois, au plus un match par participant et par journée. */
function assertCalendar(matches, ids, legs = 1) {
  const pairs = new Map();
  for (const match of matches)
    pairs.set(pair(match.slots), (pairs.get(pair(match.slots)) ?? 0) + 1);
  assert.equal(pairs.size, (ids.length * (ids.length - 1)) / 2);
  assert.ok([...pairs.values()].every((count) => count === legs));
  const byRound = new Map();
  for (const match of matches) {
    const seen = byRound.get(match.round) ?? new Set();
    for (const id of match.slots) {
      assert.ok(!seen.has(id), `${id} joue deux fois la journée ${match.round}`);
      seen.add(id);
    }
    byRound.set(match.round, seen);
  }
}

describe('generateRoundRobin', () => {
  it('4 joueurs : 6 matchs en 3 journées, chacun contre tous', () => {
    const { matches } = generateRoundRobin(entrants(4), settings());
    assert.equal(matches.length, 6);
    assert.equal(Math.max(...matches.map((match) => match.round)), 3);
    assertCalendar(matches, ['p1', 'p2', 'p3', 'p4']);
  });

  it('5 joueurs : un exempt par journée, 10 matchs en 5 journées', () => {
    const { matches } = generateRoundRobin(entrants(5), settings());
    assert.equal(matches.length, 10);
    assert.equal(Math.max(...matches.map((match) => match.round)), 5);
    assertCalendar(matches, ['p1', 'p2', 'p3', 'p4', 'p5']);
  });

  it('répartit en serpentin : les meilleurs dans des poules différentes', () => {
    const { groups, matches } = generateRoundRobin(entrants(8), settings({ groupCount: 2 }));
    assert.deepEqual(
      groups.map(({ label, entrantIds }) => [label, entrantIds]),
      [
        ['A', ['p1', 'p4', 'p5', 'p8']],
        ['B', ['p2', 'p3', 'p6', 'p7']],
      ],
    );
    assertCalendar(
      matches.filter((match) => match.group === 'A'),
      ['p1', 'p4', 'p5', 'p8'],
    );
  });

  it('aller-retour : chaque paire deux fois, places inversées au retour', () => {
    const { matches } = generateRoundRobin(entrants(4), settings({ legs: 2 }));
    assert.equal(matches.length, 12);
    assertCalendar(matches, ['p1', 'p2', 'p3', 'p4'], 2);
    const first = matches.find((match) => match.round === 1);
    const back = matches.find(
      (match) => match.round > 3 && pair(match.slots) === pair(first.slots),
    );
    assert.deepEqual(back.slots, [...first.slots].reverse());
  });

  it('refuse trop de poules et ce qu’il ne gère pas encore', () => {
    assert.throws(() => generateRoundRobin(entrants(5), settings({ groupCount: 3 })), RangeError);
    assert.throws(() => generateRoundRobin(entrants(4), settings({ qualifiers: 2 })), RangeError);
  });

  it('nomme les poules A à Z puis AA, AB…', () => {
    assert.deepEqual([0, 1, 25, 26, 27, 51, 52].map(groupLabel), [
      'A',
      'B',
      'Z',
      'AA',
      'AB',
      'AZ',
      'BA',
    ]);
  });
});

/** Match terminé : `a` bat `b` sur le score donné. */
const played = (id, a, b, [x, y]) => ({
  id,
  status: 'COMPLETED',
  winnerNextMatchId: null,
  loserNextMatchId: null,
  slots: [
    { participantId: a, score: x, isWinner: x > y },
    { participantId: b, score: y, isWinner: y > x },
  ],
});
const order = (rows) => rows.map((row) => `${row.rank}:${row.participantId}`);
const points = { win: 3, draw: 1, loss: 0 };

describe('tableStandings : départage', () => {
  // a et b ont 6 points ; b a battu a, mais a a la meilleure différence de manches.
  const league = [
    played('1', 'b', 'a', [2, 1]),
    played('2', 'a', 'c', [2, 0]),
    played('3', 'a', 'd', [2, 0]),
    played('4', 'b', 'c', [2, 1]),
    played('5', 'd', 'b', [2, 1]),
    played('6', 'c', 'd', [2, 0]),
  ];

  it('différence de manches : a devant b', () => {
    assert.deepEqual(order(tableStandings(league, points, 'SCORE_DIFFERENCE')), [
      '1:a',
      '2:b',
      '3:c',
      '4:d',
    ]);
  });

  it('confrontation directe : b, vainqueur de a, passe devant', () => {
    assert.deepEqual(order(tableStandings(league, points, 'HEAD_TO_HEAD')), [
      '1:b',
      '2:a',
      '3:c',
      '4:d',
    ]);
  });

  it('confrontation directe circulaire : la différence de manches départage', () => {
    // a bat b, b bat c, c bat a : mini-classement à égalité, la différence générale tranche
    // (a +1, c 0, b −1).
    const cycle = [
      played('1', 'a', 'b', [2, 0]),
      played('2', 'b', 'c', [2, 1]),
      played('3', 'c', 'a', [2, 1]),
    ];
    assert.deepEqual(order(tableStandings(cycle, points, 'HEAD_TO_HEAD')), ['1:a', '2:c', '3:b']);
  });

  it('égalité parfaite : rang partagé', () => {
    const tie = [played('1', 'a', 'b', [2, 1]), played('2', 'b', 'a', [2, 1])];
    assert.deepEqual(order(tableStandings(tie, points, 'HEAD_TO_HEAD')), ['1:a', '1:b']);
  });

  it('Buchholz : à points égaux, le plus fort calendrier passe devant', () => {
    // a et d ont gagné 1 match ; a a battu b (qui a ensuite gagné), d a battu c (qui a perdu).
    const swiss = [
      played('1', 'a', 'b', [2, 0]),
      played('2', 'd', 'c', [2, 0]),
      played('3', 'b', 'e', [2, 0]),
      played('4', 'f', 'c', [2, 0]),
    ];
    const rows = tableStandings(swiss, points, 'BUCHHOLZ');
    const rank = (id) => rows.find((row) => row.participantId === id).rank;
    assert.ok(rank('a') < rank('d'));
  });
});
