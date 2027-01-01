import type {
  ApiError,
  Page,
  PublicParticipant,
  PublicStage,
  StageMatches,
  TournamentSchedule,
  TournamentSummary,
} from '@epickem/shared';

import { API_URL, USE_MOCK_API } from '../config';
import { mockResponse } from './mock';

/** Message à afficher quand l'API ne répond pas du tout (réseau coupé, mauvaise adresse). */
export const NETWORK_ERROR = 'Impossible de joindre le serveur. Vérifiez votre connexion.';

/** Réponse en erreur de l'API ; `body` suit le format ApiError quand l'API a pu répondre. */
export class ApiRequestError extends Error {
  constructor(
    readonly status: number,
    readonly body: ApiError | null,
  ) {
    super(body?.message ?? `Erreur ${status}`);
    this.name = 'ApiRequestError';
  }
}

/** Message lisible pour n'importe quelle erreur levée par un appel à l'API. */
export function errorMessage(error: unknown): string {
  return error instanceof ApiRequestError ? error.message : NETWORK_ERROR;
}

/**
 * Appel JSON à l'API. Une panne réseau rejette avec l'erreur de `fetch` (TypeError),
 * une réponse en erreur avec ApiRequestError.
 */
export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  if (USE_MOCK_API) return mockFetch<T>(path);
  const response = await fetch(`${API_URL}${path}`, {
    ...init,
    headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...init.headers },
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as ApiError | null;
    throw new ApiRequestError(response.status, body);
  }
  return (response.status === 204 ? undefined : await response.json()) as T;
}

/** Mode démo : répond avec les données fictives, après un court délai comme un vrai réseau. */
async function mockFetch<T>(path: string): Promise<T> {
  await new Promise((resolve) => setTimeout(resolve, 300));
  const body = mockResponse(path);
  if (body === null) {
    throw new ApiRequestError(404, {
      statusCode: 404,
      error: 'NOT_FOUND',
      message: 'Introuvable dans les données de démo.',
    });
  }
  return body as T;
}

/** Tournois publics (inscriptions ouvertes, en cours, terminés), page par page. */
export function fetchTournaments(cursor?: string | null): Promise<Page<TournamentSummary>> {
  const query = new URLSearchParams({ limit: '20' });
  if (cursor) query.set('cursor', cursor);
  return apiFetch(`/tournaments?${query.toString()}`);
}

const tournamentPath = (slug: string) => `/tournaments/${encodeURIComponent(slug)}`;

/** Un tournoi publié, par son slug. */
export function fetchTournament(slug: string): Promise<TournamentSummary> {
  return apiFetch(tournamentPath(slug));
}

/** Matchs en cours, à venir et derniers résultats d'un tournoi. */
export function fetchSchedule(slug: string): Promise<TournamentSchedule> {
  return apiFetch(`${tournamentPath(slug)}/schedule`);
}

/** Phases d'un tournoi (poules, arbre…), dans l'ordre. */
export function fetchStages(slug: string): Promise<PublicStage[]> {
  return apiFetch(`${tournamentPath(slug)}/stages`);
}

/** Matchs d'une phase, avec les participants qui y figurent. */
export function fetchStageMatches(slug: string, order: number): Promise<StageMatches> {
  return apiFetch(`${tournamentPath(slug)}/stages/${order}/matches`);
}

/** Participants d'un tournoi. */
export function fetchParticipants(slug: string): Promise<PublicParticipant[]> {
  return apiFetch(`${tournamentPath(slug)}/participants`);
}
