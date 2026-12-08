import { fireEvent, screen } from '@testing-library/react-native';

import { NETWORK_ERROR } from '../src/api/client';
import type { ScreenProps } from '../src/navigation';
import { TournamentsScreen } from '../src/screens/TournamentsScreen';
import { jsonResponse, mockFetch, page, renderWithQuery, tournament } from '../test/helpers';

const originalFetch = global.fetch;
afterEach(() => {
  global.fetch = originalFetch;
});

async function renderScreen() {
  const navigation = { navigate: jest.fn() };
  const props = {
    navigation,
    route: { key: 'Tournaments', name: 'Tournaments' },
  } as unknown as ScreenProps<'Tournaments'>;
  await renderWithQuery(<TournamentsScreen {...props} />);
  return navigation;
}

describe('TournamentsScreen', () => {
  it('liste les tournois publics avec leur statut', async () => {
    mockFetch().mockResolvedValue(
      jsonResponse(
        page([
          tournament(),
          tournament({ id: '2', slug: 'open', name: 'Open du jeudi', status: 'REGISTRATION' }),
        ]),
      ),
    );

    await renderScreen();

    expect(await screen.findByText("Coupe d'hiver")).toBeOnTheScreen();
    expect(screen.getByText('Open du jeudi')).toBeOnTheScreen();
    expect(screen.getByText(/Inscriptions ouvertes/)).toBeOnTheScreen();
  });

  it('donne à chaque carte un nom accessible complet', async () => {
    mockFetch().mockResolvedValue(jsonResponse(page([tournament()])));

    await renderScreen();

    const card = await screen.findByRole('button', {
      name: /Coupe d'hiver, Rocket League, En cours/,
    });
    expect(card).toBeOnTheScreen();
  });

  it('ouvre la fiche du tournoi touché', async () => {
    mockFetch().mockResolvedValue(jsonResponse(page([tournament()])));
    const navigation = await renderScreen();

    await fireEvent.press(await screen.findByRole('button', { name: /Coupe d'hiver/ }));

    expect(navigation.navigate).toHaveBeenCalledWith('Tournament', {
      slug: 'coupe-d-hiver',
      name: "Coupe d'hiver",
    });
  });

  it('indique quand il n’y a aucun tournoi', async () => {
    mockFetch().mockResolvedValue(jsonResponse(page([])));

    await renderScreen();

    expect(await screen.findByText('Aucun tournoi public pour le moment.')).toBeOnTheScreen();
  });

  it('propose de réessayer quand le serveur est injoignable', async () => {
    const fetch = mockFetch()
      .mockRejectedValueOnce(new TypeError('Network request failed'))
      .mockResolvedValue(jsonResponse(page([tournament()])));

    await renderScreen();

    expect(await screen.findByText(NETWORK_ERROR)).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Réessayer' }));
    expect(await screen.findByText("Coupe d'hiver")).toBeOnTheScreen();
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});
