import type { ReactElement } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react-native';
import type { Page, TournamentSummary } from '@epickem/shared';

/** Rend un écran avec un client TanStack Query neuf, sans nouvel essai en cas d'erreur. */
export async function renderWithQuery(ui: ReactElement) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  return await render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

/** Tournoi d'exemple ; chaque champ peut être remplacé. */
export function tournament(overrides: Partial<TournamentSummary> = {}): TournamentSummary {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    slug: 'coupe-d-hiver',
    name: "Coupe d'hiver",
    status: 'IN_PROGRESS',
    visibility: 'PUBLIC',
    startsAt: '2026-12-12T13:00:00.000Z',
    locationType: 'ONLINE',
    location: null,
    participantType: 'TEAM',
    maxParticipants: 16,
    registrationMode: 'OPEN',
    registrationClosesAt: null,
    checkInOpensAt: null,
    customFields: [],
    game: { id: 'g1', slug: 'rocket-league', name: 'Rocket League' },
    organizer: { id: 'u1', username: 'bde', displayName: 'BDE Gaming' },
    source: null,
    participantCount: 12,
    ...overrides,
  };
}

export function page(items: TournamentSummary[], nextCursor: string | null = null) {
  return { items, nextCursor } satisfies Page<TournamentSummary>;
}

/** Réponse JSON telle que `fetch` la renvoie. */
export function jsonResponse(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
  } as Response;
}

/** Remplace `fetch` par une fonction simulée ; à restaurer après chaque test. */
export function mockFetch() {
  const fn = jest.fn<Promise<Response>, Parameters<typeof fetch>>();
  global.fetch = fn as unknown as typeof fetch;
  return fn;
}
