// FFA (#30) : lobbies, parties, points de placement et classement.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { ffaStandings, generateFreeForAll, placementScore } from '../dist/index.js';

const settings = (overrides = {}) => ({
  seeding: 'MANUAL',
  lobbySize: 4,
  rounds: 3,
  pointsPerKill: 1,
  placementPoints: [10, 7, 5, 3],
  ...overrides,
});
const entrants = (count) =>
  Array.from({ length: count }, (_, index) => ({ id: `p${index + 1}`, seed: index + 1 }));

describe('generateFreeForAll', () => {
  it('un seul lobby quand tout le monde y tient, une partie par manche', () => {
    const { lobbies, matches } = generateFreeForAll(entrants(4), settings());
    assert.deepEqual(lobbies, [{ label: 'A', entrantIds: ['p1', 'p2', 'p3', 'p4'] }]);
    assert.deepEqual(
      matches.map((match) => [match.lobby, match.round, match.slots.length]),
      [
        ['A', 1, 4],
        ['A', 2, 4],
        ['A', 3, 4],
      ],
    );
  });

  it('lobbies équilibrés, têtes de série réparties en serpentin', () => {
    const { lobbies, matches } = generateFreeForAll(entrants(10), settings());
    assert.deepEqual(
      lobbies.map((lobby) => lobby.entrantIds),
      [
        ['p1', 'p6', 'p7'],
        ['p2', 'p5', 'p8'],
        ['p3', 'p4', 'p9', 'p10'],
      ],
    );
    assert.equal(matches.length, 9);
    // Chaque partie réunit tout son lobby.
    for (const match of matches) {
      const lobby = lobbies.find(({ label }) => label === match.lobby);
      assert.deepEqual(match.slots, lobby.entrantIds);
    }
  });

  it('refuse moins de 2 participants et les qualifications', () => {
    assert.throws(() => generateFreeForAll(entrants(1), settings()), RangeError);
    assert.throws(() => generateFreeForAll(entrants(8), settings({ qualifiers: 4 })), RangeError);
  });
});

describe('placementScore', () => {
  it('points de la place, plus les kills', () => {
    assert.equal(placementScore(1, 0, settings()), 10);
    assert.equal(placementScore(2, 3, settings()), 10);
    assert.equal(placementScore(4, 2, settings({ pointsPerKill: 2 })), 7);
  });

  it('0 point de place au-delà du barème', () => {
    assert.equal(placementScore(5, 1, settings()), 1);
    assert.equal(placementScore(12, 0, settings()), 0);
  });
});

describe('ffaStandings', () => {
  const slot = (participantId, placement, kills) => ({
    participantId,
    placement,
    score: kills,
    points: placementScore(placement, kills, settings()),
  });
  const game = (...slots) => ({ status: 'COMPLETED', slots });

  it('somme les parties terminées ; les autres ne comptent pas', () => {
    const standings = ffaStandings([
      game(slot('a', 1, 2), slot('b', 2, 5), slot('c', 3, 0)),
      game(slot('a', 3, 0), slot('b', 1, 1), slot('c', 2, 4)),
      { status: 'SCHEDULED', slots: [slot('a', 1, 9), slot('b', 2, 0), slot('c', 3, 0)] },
    ]);
    assert.deepEqual(
      standings.map(({ participantId, rank, played, wins, kills, points }) => [
        participantId,
        rank,
        played,
        wins,
        kills,
        points,
      ]),
      [
        ['b', 1, 2, 1, 6, 23],
        ['a', 2, 2, 1, 2, 17],
        ['c', 3, 2, 0, 4, 16],
      ],
    );
  });

  it('départage par les victoires, puis les kills ; égalité parfaite : même rang', () => {
    const standings = ffaStandings([
      // a et b : 10 points chacun ; a a gagné une partie.
      game(slot('a', 1, 0), slot('b', 2, 3), slot('c', 4, 0), slot('d', 4, 0)),
    ]);
    assert.deepEqual(
      standings.map(({ participantId, rank }) => [participantId, rank]),
      [
        ['a', 1],
        ['b', 2],
        ['c', 3],
        ['d', 3],
      ],
    );
  });

  it('liste aussi qui n’a pas encore joué', () => {
    const standings = ffaStandings([
      {
        status: 'SCHEDULED',
        slots: [
          { participantId: 'a', score: null },
          { participantId: 'b', score: null },
        ],
      },
    ]);
    assert.deepEqual(
      standings.map(({ participantId, rank, points }) => [participantId, rank, points]),
      [
        ['a', 1, 0],
        ['b', 1, 0],
      ],
    );
  });
});
