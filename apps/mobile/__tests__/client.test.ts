import {
  ApiRequestError,
  errorMessage,
  fetchTournament,
  fetchTournaments,
  NETWORK_ERROR,
} from '../src/api/client';
import { jsonResponse, mockFetch, page, tournament } from '../test/helpers';

const originalFetch = global.fetch;
afterEach(() => {
  global.fetch = originalFetch;
});

describe('client API', () => {
  it("appelle GET /tournaments sur l'adresse de l'émulateur par défaut", async () => {
    const fetch = mockFetch().mockResolvedValue(jsonResponse(page([tournament()])));

    const result = await fetchTournaments();

    expect(fetch).toHaveBeenCalledWith(
      'http://10.0.2.2:4000/tournaments?limit=20',
      expect.anything(),
    );
    expect(result.items).toHaveLength(1);
  });

  it('transmet le curseur pour la page suivante', async () => {
    const fetch = mockFetch().mockResolvedValue(jsonResponse(page([])));

    await fetchTournaments('abc');

    expect(fetch.mock.calls[0]?.[0]).toContain('cursor=abc');
  });

  it("lève une ApiRequestError avec le message de l'API", async () => {
    mockFetch().mockResolvedValue(
      jsonResponse({ statusCode: 404, error: 'NOT_FOUND', message: 'Tournoi introuvable' }, 404),
    );

    const promise = fetchTournament('inconnu');

    await expect(promise).rejects.toBeInstanceOf(ApiRequestError);
    await expect(promise).rejects.toMatchObject({ status: 404, message: 'Tournoi introuvable' });
  });

  it('donne un message clair quand le serveur est injoignable', () => {
    expect(errorMessage(new TypeError('Network request failed'))).toBe(NETWORK_ERROR);
    expect(errorMessage(new ApiRequestError(500, null))).toBe('Erreur 500');
  });
});
