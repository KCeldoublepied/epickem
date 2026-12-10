import { formatParticipants, formatStart } from '../src/format';

describe('formatParticipants', () => {
  it('affiche le remplissage quand un maximum est fixé', () => {
    expect(
      formatParticipants({ participantCount: 5, maxParticipants: 16, participantType: 'TEAM' }),
    ).toBe('5 / 16 équipes');
  });

  it('affiche le nombre seul sans maximum, au singulier si besoin', () => {
    expect(
      formatParticipants({ participantCount: 1, maxParticipants: null, participantType: 'SOLO' }),
    ).toBe('1 joueur');
  });
});

describe('formatStart', () => {
  it('signale une date pas encore fixée', () => {
    expect(formatStart(null)).toBe('Date à venir');
  });

  it("affiche l'heure de Paris", () => {
    expect(formatStart('2026-12-12T13:00:00.000Z')).toContain('14:00');
  });
});
