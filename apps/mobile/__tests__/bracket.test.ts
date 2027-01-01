import {
  bySeedThenName,
  matchSections,
  matchStatusText,
  matchSummary,
  participantMap,
  scoreText,
  slotName,
} from '../src/bracket';
import { match, participant } from '../test/helpers';

const people = participantMap([
  participant('a', 'Alpha', 1),
  participant('b', 'Bravo', 4),
  participant('c', 'Charlie', 2),
  participant('d', 'Delta', 3),
]);

describe('matchSections', () => {
  it('nomme les tours depuis la fin en élimination simple', () => {
    const sections = matchSections('SINGLE_ELIMINATION', [
      match({ round: 2, position: 1 }),
      match({ round: 1, position: 2 }),
      match({ round: 1, position: 1 }),
    ]);

    expect(sections).toHaveLength(1);
    expect(sections[0].title).toBeNull();
    expect(sections[0].rounds.map((r) => r.label)).toEqual(['Demi-finales', 'Finale']);
    // Dans l'ordre de jeu : position 1 avant position 2.
    expect(sections[0].rounds[0].matches.map((m) => m.position)).toEqual([1, 2]);
  });

  it('sépare tableau gagnant (avec la grande finale) et tableau perdant en double élimination', () => {
    const sections = matchSections('DOUBLE_ELIMINATION', [
      match({ bracketSide: 'LOSERS', round: 1 }),
      match({ bracketSide: 'GRAND_FINAL', round: 1 }),
      match({ bracketSide: 'WINNERS', round: 1 }),
      match({ bracketSide: 'WINNERS', round: 2 }),
    ]);

    expect(sections.map((s) => s.title)).toEqual(['Tableau gagnant', 'Tableau perdant']);
    expect(sections[0].rounds.map((r) => r.label)).toEqual([
      'Demi-finales gagnants',
      'Finale gagnants',
      'Grande finale',
    ]);
    expect(sections[1].rounds.map((r) => r.label)).toEqual(['Finale perdants']);
  });

  it('fait une section par poule, dans l’ordre des poules', () => {
    const sections = matchSections('ROUND_ROBIN', [
      match({ groupLabel: 'B', round: 1 }),
      match({ groupLabel: 'A', round: 2 }),
      match({ groupLabel: 'A', round: 1 }),
    ]);

    expect(sections.map((s) => s.title)).toEqual(['Poule A', 'Poule B']);
    expect(sections[0].rounds.map((r) => r.label)).toEqual(['Tour 1', 'Tour 2']);
  });

  it('numérote les rondes en suisse', () => {
    const sections = matchSections('SWISS', [match({ round: 1 }), match({ round: 2 })]);
    expect(sections[0].rounds.map((r) => r.label)).toEqual(['Ronde 1', 'Ronde 2']);
  });

  it('ne renvoie rien pour une phase sans matchs', () => {
    expect(matchSections('SINGLE_ELIMINATION', [])).toEqual([]);
  });
});

describe('textes des matchs', () => {
  it('résume un match terminé avec le vainqueur en premier', () => {
    const done = match({
      status: 'COMPLETED',
      slotsOf: [
        ['d', 0, false],
        ['a', 2, true],
      ],
    });
    expect(matchSummary(done, people)).toBe('Alpha bat Delta 2 à 0');
  });

  it('donne le score d’un match en direct', () => {
    const live = match({
      status: 'LIVE',
      slotsOf: [
        ['c', 1, null],
        ['b', 1, null],
      ],
    });
    expect(matchSummary(live, people)).toBe('Charlie contre Bravo, en direct, 1 à 1');
  });

  it('nomme les places encore vides et les exempts', () => {
    const next = match({ slotsOf: [['a', null, null]] });
    expect(matchSummary(next, people)).toBe('Alpha contre À déterminer, à venir');
    expect(
      slotName({ participantId: null, isBye: true, score: null, isWinner: null }, people),
    ).toBe('Exempt');
  });

  it('affiche DQ pour un forfait et rien avant le match', () => {
    expect(scoreText({ participantId: 'a', isBye: false, score: -1, isWinner: false })).toBe('DQ');
    expect(scoreText({ participantId: 'a', isBye: false, score: null, isWinner: null })).toBe('');
  });

  it('écrit l’heure d’un match programmé, à l’heure de Paris', () => {
    const planned = match({ scheduledAt: '2026-12-12T13:00:00.000Z' });
    expect(matchStatusText(planned)).toMatch(/12 déc\..*14:00/);
    expect(matchStatusText(match({ status: 'CANCELLED' }))).toBe('Annulé');
  });
});

describe('bySeedThenName', () => {
  it('range par tête de série, puis les non classés par nom', () => {
    const sorted = [
      participant('z', 'Zoé'),
      participant('b', 'Bravo', 2),
      participant('e', 'éric'),
      participant('a', 'Alpha', 1),
    ].sort(bySeedThenName);
    expect(sorted.map((p) => p.displayName)).toEqual(['Alpha', 'Bravo', 'éric', 'Zoé']);
  });
});
