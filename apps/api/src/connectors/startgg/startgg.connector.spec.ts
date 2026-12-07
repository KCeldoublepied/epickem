import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Env } from '../../config/env';
import { parseUrl, StartggConnector } from './startgg.connector';
import { startggFetch } from './startgg.fixtures';

const REF = {
  connector: 'startgg',
  externalId: '9001',
  url: 'https://www.start.gg/tournament/coupe-de-test/event/simple-9001',
};

function connector(token: string | undefined = 'jeton-de-test') {
  const instance = new StartggConnector({ STARTGG_API_KEY: token } as Env);
  instance.retryDelayMs = 0;
  return instance;
}

function stubFetch(impl: (...args: Parameters<typeof fetch>) => Promise<Response>) {
  const mock = vi.fn(impl);
  vi.stubGlobal('fetch', mock);
  return mock;
}

afterEach(() => vi.unstubAllGlobals());

describe('parseUrl', () => {
  it('lit le tournoi et l’épreuve', () => {
    expect(parseUrl('https://www.start.gg/tournament/genesis-9-1/event/ultimate-singles')).toEqual({
      tournament: 'genesis-9-1',
      event: 'ultimate-singles',
    });
    expect(parseUrl('https://start.gg/tournament/genesis-9-1/event/melee/brackets/1/2')).toEqual({
      tournament: 'genesis-9-1',
      event: 'melee',
    });
  });

  it('accepte l’adresse d’un tournoi sans épreuve', () => {
    expect(parseUrl('https://www.start.gg/tournament/genesis-9-1/details')).toEqual({
      tournament: 'genesis-9-1',
      event: undefined,
    });
  });

  it('ignore les autres sites et les autres pages', () => {
    expect(parseUrl('https://challonge.com/tournament/x')).toBeNull();
    expect(parseUrl('https://start.gg.evil.test/tournament/x')).toBeNull();
    expect(parseUrl('https://www.start.gg/user/abc')).toBeNull();
    expect(parseUrl('pas une adresse')).toBeNull();
  });
});

describe('StartggConnector', () => {
  describe('fetchTournament', () => {
    it('convertit l’épreuve vers le modèle normalisé', async () => {
      stubFetch(startggFetch());
      const tournament = await connector().fetchTournament(REF);

      expect(tournament).toMatchObject({
        ...REF,
        name: 'Coupe de test — Simple',
        game: 'Jeu de test',
        status: 'IN_PROGRESS',
        startsAt: '2026-01-01T18:00:00.000Z',
        locationType: 'ONSITE',
        location: 'Paris',
        participantType: 'SOLO',
      });
      expect(tournament.participants).toEqual(
        [1, 2, 3, 4].map((id) => ({
          externalId: String(id),
          displayName: `Joueur ${id}`,
          seed: id,
        })),
      );
    });

    it('ne garde que les phases dont le format est géré', async () => {
      stubFetch(startggFetch());
      const { stages } = await connector().fetchTournament(REF);

      expect(stages).toHaveLength(1);
      expect(stages[0]).toMatchObject({
        name: 'Arbre',
        format: 'DOUBLE_ELIMINATION',
        status: 'IN_PROGRESS',
      });
      expect(stages[0]?.matches.map((match) => match.externalId)).not.toContain('201');
    });

    it('place chaque match dans l’arbre, sur toutes les pages', async () => {
      stubFetch(startggFetch());
      const [stage] = (await connector().fetchTournament(REF)).stages;
      const placed = Object.fromEntries(
        (stage?.matches ?? []).map((match) => [
          match.externalId,
          `${match.bracketSide} ${match.round}.${match.position}`,
        ]),
      );

      expect(placed).toEqual({
        101: 'WINNERS 1.1',
        102: 'WINNERS 1.2',
        103: 'WINNERS 2.1',
        104: 'LOSERS 1.1',
        105: 'LOSERS 2.1',
        106: 'GRAND_FINAL 1.1',
      });
    });

    it('renumérote les tours à partir de 1 dans chaque côté de l’arbre', async () => {
      // Phase finale qui reçoit des qualifiés : start.gg y fait commencer les perdants au tour -3.
      stubFetch(startggFetch({ losersRoundOffset: 2 }));
      const [stage] = (await connector().fetchTournament(REF)).stages;
      const rounds = (side: string) =>
        stage?.matches.filter((match) => match.bracketSide === side).map((match) => match.round);

      expect(rounds('LOSERS')).toEqual([1, 2]);
      expect(rounds('GRAND_FINAL')).toEqual([1]);
    });

    it('relie les matchs : où vont le vainqueur et le perdant', async () => {
      stubFetch(startggFetch());
      const [stage] = (await connector().fetchTournament(REF)).stages;
      const links = Object.fromEntries(
        (stage?.matches ?? []).map((match) => [
          match.externalId,
          [match.winnerNextExternalId, match.loserNextExternalId],
        ]),
      );

      expect(links).toEqual({
        101: ['103', '104'],
        102: ['103', '104'],
        103: ['106', '105'],
        104: ['105', null],
        105: ['106', null],
        106: [null, null],
      });
    });

    it('reprend scores, vainqueur et statut', async () => {
      stubFetch(startggFetch());
      const [stage] = (await connector().fetchTournament(REF)).stages;
      const match = (id: string) => stage?.matches.find((item) => item.externalId === id);

      expect(match('101')).toMatchObject({
        status: 'COMPLETED',
        bestOf: 3,
        completedAt: '2026-01-01T18:30:00.000Z',
        slots: [
          { participantExternalId: '1', score: 2, isWinner: true },
          { participantExternalId: '4', score: 0, isWinner: false },
        ],
      });
      expect(match('103')).toMatchObject({ status: 'LIVE', completedAt: null });
      expect(match('105')).toMatchObject({
        status: 'SCHEDULED',
        slots: [
          { participantExternalId: null, score: null, isWinner: null },
          { participantExternalId: null, score: null, isWinner: null },
        ],
      });
    });

    it('répond 404 pour une épreuve inconnue', async () => {
      stubFetch(startggFetch());
      await expect(
        connector().fetchTournament({ ...REF, externalId: '404' }),
      ).rejects.toMatchObject({ status: 404 });
    });
  });

  describe('resolveUrl', () => {
    it('retrouve l’épreuve d’une adresse', async () => {
      stubFetch(startggFetch());
      await expect(connector().resolveUrl(`${REF.url}/brackets`)).resolves.toEqual(REF);
    });

    it('prend la seule épreuve d’un tournoi', async () => {
      stubFetch(startggFetch());
      await expect(
        connector().resolveUrl('https://www.start.gg/tournament/coupe-de-test'),
      ).resolves.toEqual(REF);
    });

    it('demande de choisir quand le tournoi a plusieurs épreuves', async () => {
      stubFetch(startggFetch());
      await expect(
        connector().resolveUrl('https://www.start.gg/tournament/multi'),
      ).rejects.toMatchObject({
        status: 400,
        response: { issues: [{ path: 'url', message: expect.stringContaining('Simple, Double') }] },
      });
    });

    it('répond 404 pour un tournoi inconnu', async () => {
      stubFetch(startggFetch());
      await expect(
        connector().resolveUrl('https://www.start.gg/tournament/inconnu'),
      ).rejects.toMatchObject({ status: 404 });
    });

    it('laisse passer une adresse d’un autre site, sans appel réseau', async () => {
      const fetchMock = stubFetch(startggFetch());
      await expect(connector().resolveUrl('https://challonge.com/fr/abc')).resolves.toBeNull();
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });

  it('recherche par nom', async () => {
    stubFetch(startggFetch());
    await expect(connector().search('coupe')).resolves.toEqual([
      {
        ...REF,
        name: 'Coupe de test — Simple',
        game: 'Jeu de test',
        startsAt: '2026-01-01T18:00:00.000Z',
        participantCount: 4,
      },
    ]);
  });

  describe('pannes', () => {
    it('envoie le jeton, jamais dans l’adresse', async () => {
      const fetchMock = stubFetch(startggFetch());
      await connector().search('coupe');

      const [url, init] = fetchMock.mock.calls[0] ?? [];
      expect(url).toBe('https://api.start.gg/gql/alpha');
      expect(new Headers(init?.headers).get('authorization')).toBe('Bearer jeton-de-test');
    });

    it('répond 503 sans jeton, sans appeler start.gg', async () => {
      const fetchMock = stubFetch(startggFetch());
      await expect(connector('').search('coupe')).rejects.toMatchObject({ status: 503 });
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('répond 503 quand start.gg refuse le jeton, sans réessayer', async () => {
      const fetchMock = stubFetch(() =>
        Promise.resolve(
          Response.json(
            { success: false, message: 'Invalid authentication token' },
            { status: 400 },
          ),
        ),
      );
      await expect(connector().search('coupe')).rejects.toMatchObject({
        status: 503,
        message: expect.stringContaining('STARTGG_API_KEY'),
      });
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('réessaie après une limitation de requêtes', async () => {
      const ok = startggFetch();
      let calls = 0;
      stubFetch((...args) =>
        ++calls <= 2
          ? Promise.resolve(Response.json({ message: 'Rate limit exceeded' }, { status: 429 }))
          : ok(...args),
      );
      await expect(connector().search('coupe')).resolves.toHaveLength(1);
      expect(calls).toBe(3);
    });

    it('répond 503 si la limitation dure', async () => {
      const fetchMock = stubFetch(() =>
        Promise.resolve(Response.json({ message: 'Rate limit exceeded' }, { status: 429 })),
      );
      await expect(connector().search('coupe')).rejects.toMatchObject({ status: 503 });
      expect(fetchMock).toHaveBeenCalledTimes(4);
    });

    it('réessaie après une panne réseau, puis répond 502', async () => {
      const fetchMock = stubFetch(() => Promise.reject(new TypeError('fetch failed')));
      await expect(connector().search('coupe')).rejects.toMatchObject({ status: 502 });
      expect(fetchMock).toHaveBeenCalledTimes(4);
    });

    it('répond 502 sur une erreur GraphQL', async () => {
      stubFetch(() => Promise.resolve(Response.json({ errors: [{ message: 'Too complex' }] })));
      await expect(connector().search('coupe')).rejects.toMatchObject({ status: 502 });
    });

    it('refuse une réponse à la forme inattendue', async () => {
      stubFetch(() =>
        Promise.resolve(Response.json({ data: { tournaments: { nodes: [{ name: 42 }] } } })),
      );
      await expect(connector().search('coupe')).rejects.toMatchObject({ status: 502 });
    });
  });
});
