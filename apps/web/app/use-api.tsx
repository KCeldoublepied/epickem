'use client';

import { useEffect, useState } from 'react';

import { ApiRequestError, apiFetch, NETWORK_ERROR } from './api-client';
import styles from './tournois/voir/[slug]/tournament-view.module.css';

export interface Loaded<T> {
  data?: T;
  error?: string;
}

/**
 * Données de l'API pour `path`, rechargées quand `version` change ; rien n'est chargé tant que
 * `path` est null. Pendant un rechargement, les données précédentes restent affichées.
 */
export function useApi<T>(path: string | null, version: number): Loaded<T> {
  const [state, setState] = useState<Loaded<T> & { path?: string }>({});
  useEffect(() => {
    if (path === null) return;
    let active = true;
    apiFetch<T>(path)
      .then((data) => active && setState({ path, data }))
      .catch(
        (cause: unknown) =>
          active &&
          setState({
            path,
            error: cause instanceof ApiRequestError ? cause.message : NETWORK_ERROR,
          }),
      );
    return () => {
      active = false;
    };
  }, [path, version]);
  // Les données d'une autre adresse ne s'affichent pas le temps du chargement.
  return state.path === path ? state : {};
}

/** Chargement, erreur ou contenu de données chargées par `useApi`. */
export function Async<T>({
  loaded,
  what,
  children,
}: {
  loaded: Loaded<T>;
  what: string;
  children: (data: T) => React.ReactNode;
}) {
  if (loaded.error) return <ErrorAlert message={loaded.error} />;
  if (loaded.data === undefined) return <Loading what={what} />;
  return children(loaded.data);
}

export function Loading({ what }: { what: string }) {
  return (
    <p className={styles.empty} role="status">
      Chargement de {what}…
    </p>
  );
}

export function ErrorAlert({ message }: { message: string }) {
  return (
    <div role="alert" className={styles.alert}>
      <p>{message}</p>
    </div>
  );
}
