'use client';

import { useEffect, useState } from 'react';
import type { Page, TournamentSummary } from '@epickem/shared';

import { ApiRequestError, apiFetch } from '../api-client';

const PAGE_SIZE = 20;

export type ListState = 'loading' | 'ready' | 'logged-out' | 'error';

type ListPath = '/tournaments' | '/me/tournaments';

function fetchPage(
  path: ListPath,
  cursor: string | null,
  status: string | undefined,
  limit: number,
): Promise<Page<TournamentSummary>> {
  const query = new URLSearchParams({ limit: String(limit) });
  if (cursor) query.set('cursor', cursor);
  if (status) query.set('status', status);
  return apiFetch<Page<TournamentSummary>>(`${path}?${query}`);
}

function stateFromError(cause: unknown): ListState {
  return cause instanceof ApiRequestError && cause.status === 401 ? 'logged-out' : 'error';
}

/**
 * Liste de tournois chargée page par page (`GET /tournaments` ou `GET /me/tournaments`).
 * `status` filtre la liste publique : `IN_PROGRESS,REGISTRATION`…
 */
export function useTournamentList(path: ListPath, status?: string, limit = PAGE_SIZE) {
  const [items, setItems] = useState<TournamentSummary[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [state, setState] = useState<ListState>('loading');
  const [loadingMore, setLoadingMore] = useState(false);

  useEffect(() => {
    let current = true;
    fetchPage(path, null, status, limit).then(
      (page) => {
        if (!current) return;
        setItems(page.items);
        setNextCursor(page.nextCursor);
        setState('ready');
      },
      (cause: unknown) => current && setState(stateFromError(cause)),
    );
    return () => {
      current = false;
    };
  }, [path, status, limit]);

  async function loadMore() {
    setLoadingMore(true);
    try {
      const page = await fetchPage(path, nextCursor, status, limit);
      setItems((previous) => [...previous, ...page.items]);
      setNextCursor(page.nextCursor);
    } catch (cause) {
      setState(stateFromError(cause));
    } finally {
      setLoadingMore(false);
    }
  }

  /** Recharge la liste depuis le début, par exemple après une inscription. */
  async function reload() {
    const page = await fetchPage(path, null, status, limit);
    setItems(page.items);
    setNextCursor(page.nextCursor);
  }

  return { items, state, hasMore: nextCursor !== null, loadingMore, loadMore, reload };
}

export type TournamentList = ReturnType<typeof useTournamentList>;
