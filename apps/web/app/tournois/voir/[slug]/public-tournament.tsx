'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  LIVE_EVENTS,
  scheduleAnnouncements,
  type TournamentSchedule,
  type TournamentSummary,
} from '@epickem/shared';

import { ApiRequestError, apiFetch, NETWORK_ERROR } from '../../../api-client';
import { useLive } from '../../../live';
import { LiveBar, useAnnouncer } from '../../../live-bar';
import { RegistrationAction, useRegistrationContext } from '../../registration-action';
import { TournamentCard } from '../../tournament-card';
import styles from '../../tournois.module.css';
import { TournamentView } from './tournament-view';

export function PublicTournament({ slug }: { slug: string }) {
  const [tournament, setTournament] = useState<TournamentSummary | null>(null);
  const [alert, setAlert] = useState<string | null>(null);
  // Incrémentés après une mise à jour : le déroulé, puis le classement, rechargent leurs données.
  const [version, setVersion] = useState(0);
  const [leaderboardVersion, setLeaderboardVersion] = useState(0);
  const { context, reload } = useRegistrationContext();
  const announcer = useAnnouncer();
  // Dernier planning connu : les annonces disent ce qui a changé depuis.
  const schedule = useRef<TournamentSchedule | null>(null);
  const schedulePath = `/tournaments/${encodeURIComponent(slug)}/schedule`;

  const load = useCallback(
    () =>
      apiFetch<TournamentSummary>(`/tournaments/${encodeURIComponent(slug)}`).then(setTournament),
    [slug],
  );

  useEffect(() => {
    load().catch((cause: unknown) =>
      setAlert(cause instanceof ApiRequestError ? cause.message : NETWORK_ERROR),
    );
    apiFetch<TournamentSchedule>(schedulePath).then(
      (data) => (schedule.current = data),
      () => undefined,
    );
  }, [load, schedulePath]);

  const status = useLive(LIVE_EVENTS.watchTournament, slug, (signal) => {
    if (signal !== 'bracket') setLeaderboardVersion((value) => value + 1);
    if (signal === 'leaderboard') return;
    setVersion((value) => value + 1);
    // Échecs ignorés : l'affichage garde ses données, le prochain signal réessaiera.
    load().catch(() => undefined);
    apiFetch<TournamentSchedule>(schedulePath).then(
      (next) => {
        announcer.announce(scheduleAnnouncements(schedule.current, next));
        schedule.current = next;
      },
      () => undefined,
    );
  });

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
      <LiveBar status={status} announcer={announcer} />
      <TournamentView
        slug={slug}
        version={version}
        leaderboardVersion={leaderboardVersion}
        announce={announcer.announce}
      />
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
