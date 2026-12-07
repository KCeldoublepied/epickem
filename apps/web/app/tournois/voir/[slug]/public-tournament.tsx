'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import type { TournamentSummary } from '@epickem/shared';

import { ApiRequestError, apiFetch, NETWORK_ERROR } from '../../../api-client';
import { RegistrationAction, useRegistrationContext } from '../../registration-action';
import { TournamentCard } from '../../tournament-card';
import styles from '../../tournois.module.css';
import { TournamentView } from './tournament-view';

export function PublicTournament({ slug }: { slug: string }) {
  const [tournament, setTournament] = useState<TournamentSummary | null>(null);
  const [alert, setAlert] = useState<string | null>(null);
  // Incrémenté après une mise à jour : le déroulé recharge alors ses données.
  const [version, setVersion] = useState(0);
  const { context, reload } = useRegistrationContext();

  const load = useCallback(
    () =>
      apiFetch<TournamentSummary>(`/tournaments/${encodeURIComponent(slug)}`).then(setTournament),
    [slug],
  );

  useEffect(() => {
    load().catch((cause: unknown) =>
      setAlert(cause instanceof ApiRequestError ? cause.message : NETWORK_ERROR),
    );
  }, [load]);

  if (alert) {
    return (
      <div role="alert" className={styles.alert}>
        <p>{alert}</p>
      </div>
    );
  }
  if (!tournament) {
    return (
      <p className={styles.status} role="status">
        Chargement du tournoi…
      </p>
    );
  }

  return (
    <>
      <TournamentCard
        tournament={tournament}
        showOrganizer
        headingLevel={1}
        actions={
          tournament.source ? (
            <SyncAction
              url={tournament.source.url}
              loggedIn={Boolean(context)}
              onSynced={async () => {
                await load();
                setVersion((value) => value + 1);
              }}
            />
          ) : (
            <RegistrationAction
              tournament={tournament}
              context={context}
              onChange={() => Promise.all([reload(), load()])}
            />
          )
        }
      />
      <TournamentView slug={slug} version={version} />
    </>
  );
}

/**
 * Tournoi importé : ses résultats viennent de la source. En attendant la synchronisation
 * automatique (#41), tout compte connecté peut relancer l'import pour le mettre à jour.
 */
function SyncAction({
  url,
  loggedIn,
  onSynced,
}: {
  url: string;
  loggedIn: boolean;
  onSynced: () => Promise<void>;
}) {
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);

  if (!loggedIn) {
    return (
      <p className={styles.status}>
        <Link href="/connexion">Connectez-vous</Link> pour mettre à jour ses résultats.
      </p>
    );
  }

  async function sync() {
    setPending(true);
    setMessage(null);
    try {
      await apiFetch('/imports', { method: 'POST', body: JSON.stringify({ url }) });
      await onSynced();
      setMessage({ text: 'Résultats à jour.', error: false });
    } catch (cause) {
      setMessage({
        text: cause instanceof ApiRequestError ? cause.message : NETWORK_ERROR,
        error: true,
      });
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <button type="button" className={styles.more} disabled={pending} onClick={() => void sync()}>
        {pending ? 'Mise à jour…' : 'Mettre à jour les résultats'}
      </button>
      <p role="status" className={message?.error ? styles.cardError : styles.status}>
        {message?.text}
      </p>
    </>
  );
}
