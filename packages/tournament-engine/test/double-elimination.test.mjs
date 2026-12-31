// Génération d'un arbre à double élimination : tableaux, liens, exempts et grande finale.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { defaultStage } from '@epickem/shared';

import {
  eliminationStandings,
  generateDoubleElimination,
  needsGrandFinalReset,
  seededRandom,
  stagePreview,
} from '../dist/index.js';

const stage = (settings = {}) => {
  const base = defaultStage('DOUBLE_ELIMINATION');
  return { ...base, settings: { ...base.settings, seeding: 'MANUAL', ...settings } };
};
/** Participants avec leur tête de série : p1 est la n° 1. */
const entrants = (count) =>
  Array.from({ length: count }, (_, i) => ({ id: `p${i + 1}`, seed: i + 1 }));
const generate = (count, settings) =>
  generateDoubleElimination(entrants(count), stage(settings).settings);

const key = ({ side, round, position }) => `${side}.${round}.${position}`;
const target = (ref) => ref && `${key(ref)}/${ref.slot}`;
const ids = (match) => match.slots.map((slot) => slot.entrantId);
const ofSide = (state, side) => state.matches.filter((m) => m.side === side);
const find = (state, side, round, position) =>
  state.matches.find((m) => key(m) === key({ side, round, position }));

/**
 * Joue toute la phase en suivant les liens du moteur : `pick` désigne le vainqueur de chaque
 * match. Renvoie les matchs joués (le second match de grande finale annulé s'il n'a pas lieu)
 * et les défaites de chacun.
 */
function play(state, pick) {
  const matches = structuredClone(state.matches);
  const byKey = new Map(matches.map((m) => [key(m), m]));
  const losses = new Map();
  const place = (ref, id) => {
    const slot = byKey.get(key(ref)).slots[ref.slot - 1];
    assert.equal(slot.entrantId, null, `place ${target(ref)} déjà occupée`);
    slot.entrantId = id;
  };
  let played = 0;
  for (let progress = true; progress;) {
    progress = false;
    for (const match of matches) {
      const [a, b] = ids(match);
      if (match.winnerId || match.cancelled || !a || !b) continue;
      const winner = pick(match, a, b);
      const loser = winner === a ? b : a;
      match.winnerId = winner;
      played++;
      losses.set(loser, (losses.get(loser) ?? 0) + 1);
      const isFirstGrandFinal = match.side === 'GRAND_FINAL' && match.round === 1;
      if (isFirstGrandFinal && match.winnerNext && !needsGrandFinalReset(match, winner)) {
        byKey.get(key(match.winnerNext)).cancelled = true;
      } else {
        if (match.winnerNext) place(match.winnerNext, winner);
        if (match.loserNext) place(match.loserNext, loser);
      }
      progress = true;
    }
  }
  return { matches, played, losses };
}

/** Matchs joués, au format attendu par `eliminationStandings`. */
const asStandingMatches = (matches) =>
  matches.map((match) => ({
    id: key(match),
    status: match.cancelled ? 'CANCELLED' : 'COMPLETED',
    winnerNextMatchId: match.winnerNext && key(match.winnerNext),
    loserNextMatchId: match.loserNext && key(match.loserNext),
    slots: match.slots.map(({ entrantId }) => ({
      participantId: entrantId,
      score: null,
      isWinner: entrantId === null ? null : entrantId === match.winnerId,
    })),
  }));

const placements = (matches) =>
  eliminationStandings(asStandingMatches(matches), true)
    .map((row) => row.placement)
    .sort((a, b) => a - b);

/** Le meilleur seed gagne toujours (p1 bat p2). */
const favourite = (_match, a, b) => (Number(a.slice(1)) < Number(b.slice(1)) ? a : b);

describe('generateDoubleElimination', () => {
  it('génère les trois côtés d’un arbre de 8', () => {
    const state = generate(8);
    assert.equal(state.size, 8);
    assert.deepEqual(state.rounds, { WINNERS: 3, LOSERS: 4, GRAND_FINAL: 2 });
    assert.equal(ofSide(state, 'WINNERS').length, 7);
    assert.equal(ofSide(state, 'LOSERS').length, 6);
    assert.equal(ofSide(state, 'GRAND_FINAL').length, 2);
    assert.deepEqual(
      ofSide(state, 'WINNERS')
        .filter((m) => m.round === 1)
        .map(ids),
      [
        ['p1', 'p8'],
        ['p4', 'p5'],
        ['p2', 'p7'],
        ['p3', 'p6'],
      ],
    );
  });

  it('relie le tableau gagnant, le tableau perdant et la grande finale', () => {
    const links = generate(8).matches.map((m) => [
      key(m),
      target(m.winnerNext),
      target(m.loserNext),
    ]);
    assert.deepEqual(links, [
      ['WINNERS.1.1', 'WINNERS.2.1/1', 'LOSERS.1.1/1'],
      ['WINNERS.1.2', 'WINNERS.2.1/2', 'LOSERS.1.1/2'],
      ['WINNERS.1.3', 'WINNERS.2.2/1', 'LOSERS.1.2/1'],
      ['WINNERS.1.4', 'WINNERS.2.2/2', 'LOSERS.1.2/2'],
      // Les perdants du tour 2 arrivent croisés : pas de revanche immédiate du tour 1.
      ['WINNERS.2.1', 'WINNERS.3.1/1', 'LOSERS.2.2/1'],
      ['WINNERS.2.2', 'WINNERS.3.1/2', 'LOSERS.2.1/1'],
      ['WINNERS.3.1', 'GRAND_FINAL.1.1/1', 'LOSERS.4.1/1'],
      ['LOSERS.1.1', 'LOSERS.2.1/2', null],
      ['LOSERS.1.2', 'LOSERS.2.2/2', null],
      ['LOSERS.2.1', 'LOSERS.3.1/1', null],
      ['LOSERS.2.2', 'LOSERS.3.1/2', null],
      ['LOSERS.3.1', 'LOSERS.4.1/2', null],
      ['LOSERS.4.1', 'GRAND_FINAL.1.1/2', null],
      ['GRAND_FINAL.1.1', 'GRAND_FINAL.2.1/1', 'GRAND_FINAL.2.1/2'],
      ['GRAND_FINAL.2.1', null, null],
    ]);
  });

  it('croise un tour pair du tableau perdant sur deux', () => {
    const state = generate(16);
    const drops = (round) =>
      ofSide(state, 'WINNERS')
        .filter((m) => m.round === round)
        .map((m) => target(m.loserNext));
    // Tour 2 du tableau gagnant : à l'envers ; tour 3 : dans l'ordre.
    assert.deepEqual(drops(2), ['LOSERS.2.4/1', 'LOSERS.2.3/1', 'LOSERS.2.2/1', 'LOSERS.2.1/1']);
    assert.deepEqual(drops(3), ['LOSERS.4.1/1', 'LOSERS.4.2/1']);
  });

  describe('exempts', () => {
    it('ne crée aucun match du tableau perdant sans adversaire possible', () => {
      // Arbre de 8 à 5 : p1, p2 et p3 passent d'office ; seul p4-p5 perd au tour 1.
      const state = generate(5);
      assert.deepEqual(state.rounds, { WINNERS: 3, LOSERS: 3, GRAND_FINAL: 2 });
      assert.deepEqual(
        ofSide(state, 'LOSERS').map((m) => [key(m), target(m.winnerNext)]),
        [
          ['LOSERS.1.1', 'LOSERS.2.1/1'],
          ['LOSERS.2.1', 'LOSERS.3.1/2'],
          ['LOSERS.3.1', 'GRAND_FINAL.1.1/2'],
        ],
      );
      const dropOf = (round, position) => target(find(state, 'WINNERS', round, position).loserNext);
      // Le perdant de p4-p5 attend celui du tour 2 croisé, sans jouer de match contre personne.
      assert.equal(dropOf(1, 2), 'LOSERS.1.1/2');
      assert.equal(dropOf(2, 2), 'LOSERS.1.1/1');
      assert.equal(dropOf(2, 1), 'LOSERS.2.1/2');
      assert.equal(dropOf(3, 1), 'LOSERS.3.1/1');
      // Un match face à un exempt n'a pas de perdant.
      for (const position of [1, 3, 4]) assert.equal(dropOf(1, position), null);
    });

    it("qualifie d'office face à un exempt, comme en élimination simple", () => {
      const state = generate(6);
      const first = find(state, 'WINNERS', 1, 1);
      assert.deepEqual(first.slots, [
        { entrantId: 'p1', isBye: false },
        { entrantId: null, isBye: true },
      ]);
      assert.equal(first.winnerId, 'p1');
      assert.equal(find(state, 'WINNERS', 2, 1).slots[0].entrantId, 'p1');
    });

    it('ne laisse d’exempt qu’au premier tour du tableau gagnant', () => {
      for (let count = 2; count <= 40; count++) {
        for (const match of generate(count).matches) {
          if (match.side === 'WINNERS' && match.round === 1) continue;
          assert.ok(!match.slots.some((slot) => slot.isBye), `${count} : ${key(match)}`);
        }
      }
    });
  });

  it('à 2 participants, envoie le perdant directement en grande finale', () => {
    const state = generate(2);
    assert.deepEqual(state.rounds, { WINNERS: 1, LOSERS: 0, GRAND_FINAL: 2 });
    assert.equal(target(find(state, 'WINNERS', 1, 1).loserNext), 'GRAND_FINAL.1.1/2');
  });

  describe('déroulement complet', () => {
    for (let count = 2; count <= 40; count++) {
      it(`${count} participants : éliminé à la deuxième défaite`, () => {
        const state = generate(count);
        const preview = stagePreview(stage(), count);
        for (const [name, pick] of [
          ['favori', favourite],
          ['hasard', ((random) => (_m, a, b) => (random() < 0.5 ? a : b))(seededRandom(count))],
        ]) {
          const { matches, played, losses } = play(state, pick);
          assert.ok(
            matches.every((m) => m.winnerId || m.cancelled),
            `${name} : match jamais joué`,
          );
          // Vainqueur du dernier match de grande finale joué.
          const { winnerId: champion } = matches.findLast(
            (m) => m.side === 'GRAND_FINAL' && !m.cancelled,
          );
          for (const { id } of entrants(count)) {
            const expected = id === champion ? [0, 1] : [2];
            assert.ok(expected.includes(losses.get(id) ?? 0), `${name} : ${id}`);
          }
          // Mêmes nombres de matchs que l'aperçu affiché à l'organisateur.
          assert.ok(played >= preview.minMatches && played <= preview.maxMatches, name);

          // Classement : une place par participant, à la façon 1, 2, 3, 4, 5, 5, 7, 7…
          const places = placements(matches);
          assert.equal(places.length, count);
          assert.deepEqual(places.slice(0, Math.min(count, 3)), [1, 2, 3].slice(0, count));
          // Une place partagée par c participants est suivie de la place + c.
          places.forEach((place) => assert.equal(places.indexOf(place) + 1, place, name));
        }
      });
    }

    it('classe 16 participants 1, 2, 3, 4, 5, 5, 7, 7, 9 ×4, 13 ×4', () => {
      assert.deepEqual(
        placements(play(generate(16), favourite).matches),
        [1, 2, 3, 4, 5, 5, 7, 7, 9, 9, 9, 9, 13, 13, 13, 13],
      );
    });
  });

  describe('grande finale', () => {
    it('annule la revanche si le vainqueur du tableau gagnant remporte la première', () => {
      const { matches, played } = play(generate(4), favourite);
      assert.ok(matches.find((m) => key(m) === 'GRAND_FINAL.2.1').cancelled);
      assert.equal(played, 6);
    });

    it('joue la revanche si le vainqueur du tableau perdant remporte la première', () => {
      // p1 gagne tout, sauf la première grande finale.
      const pick = (match, a, b) =>
        key(match) === 'GRAND_FINAL.1.1' ? (a === 'p1' ? b : a) : favourite(match, a, b);
      const { matches, played } = play(generate(4), pick);
      const reset = matches.find((m) => key(m) === 'GRAND_FINAL.2.1');
      assert.equal(reset.cancelled, undefined);
      assert.equal(reset.winnerId, 'p1');
      assert.equal(played, 7);
    });

    it('sans remise à zéro, une seule grande finale', () => {
      const state = generate(8, { grandFinalReset: false });
      assert.equal(state.rounds.GRAND_FINAL, 1);
      const [final] = ofSide(state, 'GRAND_FINAL');
      assert.equal(final.winnerNext, null);
      assert.equal(final.loserNext, null);
    });

    it('applique le format de la grande finale', () => {
      const state = generate(8, { bestOf: 3, finalBestOf: 5 });
      assert.ok(ofSide(state, 'GRAND_FINAL').every((m) => m.bestOf === 5));
      assert.ok(state.matches.filter((m) => m.side !== 'GRAND_FINAL').every((m) => m.bestOf === 3));
      assert.ok(generate(8, { bestOf: 3 }).matches.every((m) => m.bestOf === 3));
    });
  });

  describe('réglages', () => {
    it('refuse des qualifiés pour la phase suivante (#31)', () => {
      assert.throws(() => generate(8, { qualifiers: 4 }), RangeError);
    });

    it('refuse un placement pas encore géré (#31)', () => {
      for (const seeding of ['PREVIOUS_STANDINGS', 'CROSS_GROUPS']) {
        assert.throws(() => generate(8, { seeding }), RangeError);
      }
    });

    it('rejoue le même tirage au sort avec la même graine', () => {
      const draw = (seed) =>
        generateDoubleElimination(
          entrants(12),
          stage({ seeding: 'RANDOM' }).settings,
          seededRandom(seed),
        ).matches.map(ids);
      assert.deepEqual(draw(7), draw(7));
    });
  });
});
