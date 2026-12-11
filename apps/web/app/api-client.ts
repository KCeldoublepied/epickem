import type { ApiError } from '@epickem/shared';

/**
 * Adresse de l'API vue par le navigateur. En ligne : /api, relayé vers l'API par le site
 * (API_PROXY_TARGET, voir next.config.mjs), pour que le cookie de session reste sur le domaine du site.
 */
export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';

/** Message à afficher quand `apiFetch` rejette sans ApiRequestError (panne réseau). */
export const NETWORK_ERROR = 'Impossible de joindre le serveur. Réessayez dans un instant.';

/** Réponse en erreur de l'API ; `body` suit le format ApiError quand l'API a pu répondre. */
export class ApiRequestError extends Error {
  constructor(
    readonly status: number,
    readonly body: ApiError | null,
  ) {
    super(body?.message ?? `Erreur ${status}`);
  }
}

/**
 * Appel JSON à l'API. `credentials: 'include'` envoie et reçoit le cookie de session httpOnly.
 * Une panne réseau rejette avec l'erreur de `fetch` (TypeError), pas avec ApiRequestError.
 */
export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`${API_URL}${path}`, {
    ...init,
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...init.headers },
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as ApiError | null;
    throw new ApiRequestError(response.status, body);
  }
  return (response.status === 204 ? undefined : await response.json()) as T;
}
