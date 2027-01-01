import { fireEvent, screen } from '@testing-library/react-native';
import type { PublicStage, StageMatches, TournamentSchedule } from '@epickem/shared';

import { API_URL } from '../src/config';
import type { ScreenProps } from '../src/navigation';
import { TournamentScreen } from '../src/screens/TournamentScreen';
import {
  jsonResponse,
  match,
  mockFetch,
  participant,
  renderWithQuery,
  tournament,
} from '../test/helpers';

const originalFetch = global.fetch;
afterEach(() => {
  global.fetch = originalFetch;
});

const people = [
  participant('a', 'Alpha', 1),
  participant('b', 'Bravo', 4),
  participant('c', 'Charlie', 2),
  participant('d', 'Delta', 3),
];

const semiDone = match({
  round: 1,
  position: 1,
  status: 'COMPLETED',
  slotsOf: [
    ['a', 2, true],
    ['d', 0, false],
  ],
});
const semiLive = match({
  round: 1,
  position: 2,
  status: 'LIVE',
  slotsOf: [
    ['c', 1, null],
    ['b', 1, null],
  ],
});
const final = match({ round: 2, position: 1, slotsOf: [['a', null, null]] });
const stage = { order: 1, name: 'Phase finale' };

const schedule: TournamentSchedule = {
  live: [{ ...semiLive, stage }],
  upcoming: [{ ...final, stage }],
  recent: [{ ...semiDone, stage }],
  participants: people,
};
const stages: PublicStage[] = [
  {
    id: 's1',
    order: 1,
    name: 'Phase finale',
    format: 'SINGLE_ELIMINATION',
    status: 'IN_PROGRESS',
    matchCount: 3,
    progress: { played: 1, total: 3 },
    groups: [],
  },
];
const stageMatches: StageMatches = { matches: [final, semiLive, semiDone], participants: people };

/** Simule l'API : une réponse par chemin, 404 pour le reste. */
function mockApi(routes: Record<string, unknown>) {
  return mockFetch().mockImplementation((input) => {
    const path = String(input).replace(API_URL, '');
    return Promise.resolve(
      path in routes
        ? jsonResponse(routes[path])
        : jsonResponse({ statusCode: 404, error: 'NOT_FOUND', message: 'Introuvable.' }, 404),
    );
  });
}

const base = '/tournaments/coupe-d-hiver';
const allRoutes = {
  [base]: tournament(),
  [`${base}/schedule`]: schedule,
  [`${base}/stages`]: stages,
  [`${base}/stages/1/matches`]: stageMatches,
  [`${base}/participants`]: people,
};

async function renderScreen() {
  const props = {
    navigation: { navigate: jest.fn() },
    route: {
      key: 'Tournament',
      name: 'Tournament',
      params: { slug: 'coupe-d-hiver', name: "Coupe d'hiver" },
    },
  } as unknown as ScreenProps<'Tournament'>;
  await renderWithQuery(<TournamentScreen {...props} />);
}

describe('TournamentScreen', () => {
  it('ouvre sur les matchs : en direct, à venir et derniers résultats', async () => {
    mockApi(allRoutes);
    await renderScreen();

    expect(await screen.findByRole('header', { name: 'En direct' })).toBeOnTheScreen();
    expect(screen.getByRole('header', { name: 'À venir' })).toBeOnTheScreen();
    expect(screen.getByRole('header', { name: 'Derniers résultats' })).toBeOnTheScreen();
    expect(
      screen.getByLabelText('Phase finale, Charlie contre Bravo, en direct, 1 à 1'),
    ).toBeOnTheScreen();
    expect(screen.getByLabelText('Phase finale, Alpha bat Delta 2 à 0')).toBeOnTheScreen();
    expect(screen.getByText(/Mis à jour automatiquement toutes les 15 secondes/)).toBeOnTheScreen();
  });

  it('présente des onglets accessibles, celui des matchs sélectionné', async () => {
    mockApi(allRoutes);
    await renderScreen();

    expect(await screen.findByRole('tab', { name: 'Matchs', selected: true })).toBeOnTheScreen();
    expect(screen.getByRole('tab', { name: 'Arbre', selected: false })).toBeOnTheScreen();
  });

  it('montre l’arbre tour par tour', async () => {
    mockApi(allRoutes);
    await renderScreen();

    await fireEvent.press(await screen.findByRole('tab', { name: 'Arbre' }));

    expect(await screen.findByRole('header', { name: 'Demi-finales' })).toBeOnTheScreen();
    expect(screen.getByRole('header', { name: 'Finale' })).toBeOnTheScreen();
    expect(screen.getByLabelText('Finale, Alpha contre À déterminer, à venir')).toBeOnTheScreen();
  });

  it('range les participants par tête de série', async () => {
    mockApi(allRoutes);
    await renderScreen();

    await fireEvent.press(await screen.findByRole('tab', { name: 'Participants' }));

    const rows = await screen.findAllByLabelText(/tête de série/);
    expect(rows.map((row) => row.props.accessibilityLabel)).toEqual([
      'Alpha, tête de série 1',
      'Charlie, tête de série 2',
      'Delta, tête de série 3',
      'Bravo, tête de série 4',
    ]);
  });

  it('ouvre sur les participants quand les inscriptions sont ouvertes', async () => {
    mockApi({ ...allRoutes, [base]: tournament({ status: 'REGISTRATION' }) });
    await renderScreen();

    expect(
      await screen.findByRole('tab', { name: 'Participants', selected: true }),
    ).toBeOnTheScreen();
    expect(screen.queryByText(/Mis à jour automatiquement/)).not.toBeOnTheScreen();
  });

  it('affiche une erreur et réessaie quand le planning ne répond pas', async () => {
    const { [`${base}/schedule`]: _, ...withoutSchedule } = allRoutes;
    const fetch = mockApi(withoutSchedule);
    await renderScreen();

    expect(await screen.findByText('Introuvable.')).toBeOnTheScreen();
    fetch.mockImplementation(() => Promise.resolve(jsonResponse(schedule)));
    await fireEvent.press(screen.getByRole('button', { name: 'Réessayer' }));

    expect(await screen.findByRole('header', { name: 'En direct' })).toBeOnTheScreen();
  });

  it('prévient quand aucun match n’est encore programmé', async () => {
    mockApi({
      ...allRoutes,
      [`${base}/schedule`]: { live: [], upcoming: [], recent: [], participants: [] },
    });
    await renderScreen();

    expect(await screen.findByText("Aucun match programmé pour l'instant.")).toBeOnTheScreen();
  });
});
