import type {
  Page,
  PublicStage,
  StageMatches,
  TournamentSchedule,
  TournamentSummary,
} from '@epickem/shared';

import { mockResponse } from '../src/api/mock';
import { matchSections } from '../src/bracket';

describe('données de démo', () => {
  it('liste trois tournois publics de statuts différents', () => {
    const page = mockResponse('/tournaments?limit=20') as Page<TournamentSummary>;
    expect(page.items.map((t) => t.status)).toEqual(['IN_PROGRESS', 'IN_PROGRESS', 'REGISTRATION']);
    expect(page.nextCursor).toBeNull();
  });

  it('donne un arbre complet à la coupe, de quarts à la finale', () => {
    const stages = mockResponse('/tournaments/coupe-d-hiver/stages') as PublicStage[];
    const { matches } = mockResponse('/tournaments/coupe-d-hiver/stages/1/matches') as StageMatches;
    const [section] = matchSections(stages[0].format, matches);
    expect(section.rounds.map((r) => r.label)).toEqual([
      'Quarts de finale',
      'Demi-finales',
      'Finale',
    ]);
  });

  it('range les matchs du planning en direct, à venir et terminés', () => {
    const schedule = mockResponse('/tournaments/ligue-du-jeudi/schedule') as TournamentSchedule;
    expect(schedule.live.every((m) => m.status === 'LIVE')).toBe(true);
    expect(schedule.upcoming.every((m) => m.status === 'SCHEDULED')).toBe(true);
    expect(schedule.recent).toHaveLength(8);
  });

  it('répond null à une route inconnue', () => {
    expect(mockResponse('/tournaments/inconnu')).toBeNull();
    expect(mockResponse('/tournaments/coupe-d-hiver/stages/9/matches')).toBeNull();
    expect(mockResponse('/auth/me')).toBeNull();
  });
});
