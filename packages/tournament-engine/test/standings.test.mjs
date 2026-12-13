// Classements calculés à partir des matchs d'une phase : arbres à élimination et poules.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { eliminationStandings, tableStandings } from '../dist/index.js';

/** Match terminé : `a` bat `b`, sauf si `winner` vaut null (match à venir) ou 'draw'. */
const match = (id, a, b, { next = null, loserNext = null, winner = a, score = [2, 0] } = {}) => ({
  id,
  status: winner === null ? 'SCHEDULED' : 'COMPLETED',
  winnerNextMatchId: next,
  loserNextMatchId: loserNext,
  slots: [
    {
      participantId: a,
      score: winner === null ? null : score[0],
      isWinner: winner === null || winner === 'draw' ? null : winner === a,
    },
    {
      participantId: b,
      score: winner === null ? null : score[1],
      isWinner: winner === null || winner === 'draw' ? null : winner === b,
    },
  ],
});

const placements = (standings) =>
  Object.fromEntries(standings.map((row) => [row.participantId, row.placement]));

describe('eliminationStandings', () => {
  // Élimination simple à 8 : le meilleur seed gagne toujours.
  const single = [
    match('q1', 'p1', 'p8', { next: 's1' }),
    match('q2', 'p4', 'p5', { next: 's1' }),
    match('q3', 'p2', 'p7', { next: 's2' }),
    match('q4', 'p3', 'p6', { next: 's2' }),
    match('s1', 'p1', 'p4', { next: 'f' }),
    match('s2', 'p2', 'p3', { next: 'f' }),
    match('f', 'p1', 'p2'),
  ];

  it('élimination simple : 1, 2, 3, 3, 5, 5, 5, 5', () => {
    assert.deepEqual(placements(eliminationStandings(single, true)), {
      p1: 1,
      p2: 2,
      p4: 3,
      p3: 3,
      p8: 5,
      p5: 5,
      p7: 5,
      p6: 5,
    });
  });

  // Même arbre avec petite finale : les perdants des demies y vont au lieu d'être éliminés.
  const withThirdPlace = (played) => [
    ...single.slice(0, 4),
    match('s1', 'p1', 'p4', { next: 'f', loserNext: 't' }),
    match('s2', 'p2', 'p3', { next: 'f', loserNext: 't' }),
    match('f', 'p1', 'p2'),
    match('t', 'p4', 'p3', { winner: played ? 'p3' : null }),
  ];

  it('petite finale : 1, 2, 3, 4, puis 5 pour les quarts', () => {
    assert.deepEqual(placements(eliminationStandings(withThirdPlace(true), true)), {
      p1: 1,
      p2: 2,
      p3: 3,
      p4: 4,
      p8: 5,
      p5: 5,
      p7: 5,
      p6: 5,
    });
  });

  it('petite finale à jouer : le finaliste est 2e, ses deux joueurs restent en lice', () => {
    const standings = placements(eliminationStandings(withThirdPlace(false), false));
    assert.deepEqual(
      [standings.p1, standings.p2, standings.p3, standings.p4, standings.p5],
      [null, 2, null, null, 5],
    );
  });

  it('compte victoires et défaites', () => {
    const p1 = eliminationStandings(single, true).find((row) => row.participantId === 'p1');
    assert.deepEqual(p1, { participantId: 'p1', placement: 1, wins: 3, losses: 0 });
  });

  it('ne désigne pas de vainqueur tant que la phase n’est pas terminée', () => {
    const live = [...single.slice(0, 6), match('f', 'p1', 'p2', { winner: null })];
    const standings = placements(eliminationStandings(live, false));
    assert.equal(standings.p1, null);
    assert.equal(standings.p2, null);
    assert.equal(standings.p4, 3);
  });

  it('double élimination à 4 : 1, 2, 3, 4', () => {
    const double = [
      match('w1', 'p1', 'p4', { next: 'wf', loserNext: 'l1' }),
      match('w2', 'p2', 'p3', { next: 'wf', loserNext: 'l1' }),
      match('wf', 'p1', 'p2', { next: 'gf', loserNext: 'lf' }),
      match('l1', 'p3', 'p4', { next: 'lf' }),
      match('lf', 'p2', 'p3', { next: 'gf' }),
      match('gf', 'p1', 'p2'),
    ];
    assert.deepEqual(placements(eliminationStandings(double, true)), {
      p1: 1,
      p2: 2,
      p3: 3,
      p4: 4,
    });
  });

  it('laisse sans place les qualifiés d’une poule', () => {
    // Poule à 4 dont les deux finalistes passent à la phase suivante (aucun match après).
    const pool = [
      match('a', 'p1', 'p4', { next: 'c' }),
      match('b', 'p2', 'p3', { next: 'd' }),
      match('c', 'p1', 'p5'),
      match('d', 'p2', 'p6'),
    ];
    const standings = placements(eliminationStandings(pool, true));
    assert.equal(standings.p1, null);
    assert.equal(standings.p2, null);
    assert.equal(standings.p5, 3);
    assert.equal(standings.p4, 5);
  });
});

describe('tableStandings', () => {
  it('classe aux points, puis à la différence de score', () => {
    const standings = tableStandings([
      match('1', 'a', 'b', { score: [2, 1] }),
      match('2', 'a', 'c', { winner: 'c', score: [0, 2] }),
      match('3', 'b', 'c', { winner: 'b', score: [2, 0] }),
    ]);
    assert.deepEqual(
      standings.map((row) => [row.participantId, row.rank, row.points, row.wins, row.losses]),
      // Différences : b +1, c 0, a -1.
      [
        ['b', 1, 3, 1, 1],
        ['c', 2, 3, 1, 1],
        ['a', 3, 3, 1, 1],
      ],
    );
  });

  it('compte un nul et partage le rang en cas d’égalité parfaite', () => {
    const standings = tableStandings([match('1', 'a', 'b', { winner: 'draw', score: [1, 1] })]);
    assert.deepEqual(
      standings.map((row) => [row.rank, row.draws, row.points]),
      [
        [1, 1, 1],
        [1, 1, 1],
      ],
    );
  });

  it('ignore les matchs à venir et les forfaits notés -1', () => {
    const standings = tableStandings(
      [match('1', 'a', 'b', { score: [0, -1] }), match('2', 'a', 'c', { winner: null })],
      { win: 2, draw: 1, loss: 0 },
    );
    const a = standings.find((row) => row.participantId === 'a');
    assert.deepEqual([a.played, a.points, a.scoreFor, a.scoreAgainst], [1, 2, 0, 0]);
    assert.equal(standings.find((row) => row.participantId === 'c').played, 0);
  });
});
