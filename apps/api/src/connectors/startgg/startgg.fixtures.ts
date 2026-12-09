// Réponses de l'API start.gg pour les tests, à la forme relevée sur l'API réelle : une épreuve
// en double élimination à 4 joueurs, plus une phase d'exhibition que le connecteur ignore.
// Aucun test n'appelle start.gg (03-B).

const slot = (
  entrantId: number | null,
  score: number | null,
  prereq?: { id: string; placement: 1 | 2 },
) => ({
  slotIndex: undefined as number | undefined,
  prereqId: prereq?.id ?? null,
  prereqType: prereq ? 'set' : 'seed',
  prereqPlacement: prereq?.placement ?? null,
  entrant: entrantId === null ? null : { id: entrantId },
  standing: entrantId === null ? null : { stats: { score: { value: score } } },
});

type Slot = ReturnType<typeof slot>;

function set(
  id: number,
  round: number,
  identifier: string,
  fullRoundText: string,
  state: number,
  winnerId: number | null,
  slots: [Slot, Slot],
  phaseId = 10,
) {
  return {
    id,
    round,
    identifier,
    fullRoundText,
    state,
    winnerId,
    startAt: 1767290400,
    startedAt: state === 1 ? null : 1767290500,
    completedAt: state === 3 ? 1767292200 : null,
    totalGames: 3,
    phaseGroup: { displayIdentifier: '1', phase: { id: phaseId } },
    slots: slots.map((item, slotIndex) => ({ ...item, slotIndex })),
  };
}

export interface StartggFixtureOptions {
  eventId?: number;
  tournamentName?: string;
  game?: string;
  /** Score du joueur 1 dans le premier match : le changer simule une correction à la source. */
  firstScore?: number;
  /** État de l'épreuve chez start.gg : CREATED, ACTIVE ou COMPLETED. */
  state?: string;
  /** Décalage des tours perdants, comme dans une phase qui reçoit des qualifiés (-3, -4…). */
  losersRoundOffset?: number;
}

/** Simule start.gg : renvoie le contenu de `data` pour une requête GraphQL. */
export function startggFixture({
  eventId = 9001,
  tournamentName = 'Coupe de test',
  game = 'Jeu de test',
  firstScore = 2,
  state = 'ACTIVE',
  losersRoundOffset = 0,
}: StartggFixtureOptions = {}) {
  const slug = `tournament/coupe-de-test/event/simple-${eventId}`;
  const ref = { id: eventId, name: 'Simple', slug };
  const sets = [
    // Volontairement dans le désordre : le connecteur trie par lettre de match.
    set(102, 1, 'B', 'Winners Semi-Final', 3, 3, [slot(2, 1), slot(3, 2)]),
    set(101, 1, 'A', 'Winners Semi-Final', 3, 1, [slot(1, firstScore), slot(4, 0)]),
    set(103, 2, 'C', 'Winners Final', 2, null, [
      slot(1, null, { id: '101', placement: 1 }),
      slot(3, null, { id: '102', placement: 1 }),
    ]),
    set(104, -1 - losersRoundOffset, 'D', 'Losers Semi-Final', 1, null, [
      slot(4, null, { id: '101', placement: 2 }),
      slot(2, null, { id: '102', placement: 2 }),
    ]),
    set(105, -2 - losersRoundOffset, 'E', 'Losers Final', 1, null, [
      slot(null, null, { id: '103', placement: 2 }),
      slot(null, null, { id: '104', placement: 1 }),
    ]),
    set(106, 3, 'F', 'Grand Final', 1, null, [
      slot(null, null, { id: '103', placement: 1 }),
      slot(null, null, { id: '105', placement: 1 }),
    ]),
    set(201, 1, 'A', 'Exhibition', 1, null, [slot(1, null), slot(2, null)], 11),
  ];

  return (query: string, variables: Record<string, unknown>): unknown => {
    if (query.includes('query Search')) {
      return {
        tournaments: {
          nodes: [
            {
              name: tournamentName,
              events: [{ ...ref, startAt: 1767290400, numEntrants: 4, videogame: { name: game } }],
            },
          ],
        },
      };
    }
    if (query.includes('query EventRef')) return { event: variables['slug'] === slug ? ref : null };
    if (query.includes('query TournamentEvents')) {
      if (variables['slug'] === 'coupe-de-test') return { tournament: { events: [ref] } };
      if (variables['slug'] === 'multi') {
        return { tournament: { events: [ref, { id: 9, name: 'Double', slug: 'x' }] } };
      }
      return { tournament: null };
    }
    if (query.includes('query Entrants')) {
      return {
        event: {
          entrants: {
            pageInfo: { totalPages: 1 },
            nodes: [1, 2, 3, 4].map((id) => ({ id, name: `Joueur ${id}`, initialSeedNum: id })),
          },
        },
      };
    }
    if (query.includes('query Sets')) {
      // Deux pages, pour exercer la pagination.
      const page = variables['page'] === 1 ? sets.slice(0, 4) : sets.slice(4);
      return { event: { sets: { pageInfo: { totalPages: 2 }, nodes: page } } };
    }
    if (query.includes('query Event')) {
      if (String(variables['id']) !== String(eventId)) return { event: null };
      return {
        event: {
          name: 'Simple',
          slug,
          state,
          startAt: 1767290400,
          isOnline: false,
          teamRosterSize: null,
          videogame: { name: game },
          tournament: { name: tournamentName, endAt: 1767376800, city: 'Paris', venueName: null },
          phases: [
            {
              id: 11,
              name: 'Showmatch',
              bracketType: 'EXHIBITION',
              phaseOrder: 2,
              state: 'CREATED',
            },
            {
              id: 10,
              name: 'Arbre',
              bracketType: 'DOUBLE_ELIMINATION',
              phaseOrder: 1,
              state: 'ACTIVE',
              groupCount: 1,
            },
          ],
        },
      };
    }
    throw new Error(`Requête inattendue : ${query}`);
  };
}

/** `fetch` de remplacement branché sur la simulation ; à passer à `vi.stubGlobal('fetch', …)`. */
export function startggFetch(options?: StartggFixtureOptions) {
  const respond = startggFixture(options);
  return (_url: unknown, init?: RequestInit): Promise<Response> => {
    const { query, variables } = JSON.parse(String(init?.body)) as {
      query: string;
      variables: Record<string, unknown>;
    };
    return Promise.resolve(Response.json({ data: respond(query, variables) }));
  };
}
