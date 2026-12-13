'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  type Leaderboard,
  LIVE_EVENTS,
  type PublicStage,
  scheduleAnnouncements,
  type TournamentPredictions,
  type TournamentSchedule,
  type TournamentSummary,
  type UserProfile,
} from '@epickem/shared';

import { ApiRequestError, apiFetch, NETWORK_ERROR } from '../../../api-client';
import { useLive } from '../../../live';
import { LiveBar, useAnnouncer } from '../../../live-bar';
import { useApi } from '../../../use-api';
import { RegistrationAction, useRegistrationContext } from '../../registration-action';
import { TournamentCard } from '../../tournament-card';
import styles from '../../tournois.module.css';
import { TournamentOverview } from './overview';
import { type TabId, TournamentView } from './tournament-view';

export function PublicTournament({ slug }: { slug: string }) {
  const base = `/tournaments/${encodeURIComponent(slug)}`;
  const [tournament, setTournament] = useState<TournamentSummary | null>(null);
  const [alert, setAlert] = useState<string | null>(null);
  // Incrémentés après une mise à jour : le déroulé, puis le classement, rechargent leurs données.
  const [version, setVersion] = useState(0);
  const [leaderboardVersion, setLeaderboardVersion] = useState(0);
  const [tab, setTab] = useState<TabId>('arbre');
  const { context, reload } = useRegistrationContext();
  const announcer = useAnnouncer();

  // Sans connexion, /me répond 401 : `data` reste vide.
  const me = useApi<UserProfile>('/me', 0);
  const account = me.data;
  // null tant que /me n'a pas répondu : ni « connectez-vous » ni formulaire ne clignotent.
  const loggedIn = account ? true : me.error ? false : null;
  const stages = useApi<PublicStage[]>(`${base}/stages`, version);
  const schedule = useApi<TournamentSchedule>(`${base}/schedule`, version);
  const myRank = useApi<Leaderboard>(
    account ? `${base}/leaderboard?limit=1` : null,
    leaderboardVersion,
  ).data;
  // Rechargés à chaque signal du direct (un match lancé ferme ses pronostics) et après un pronostic.
  const [predictionsVersion, setPredictionsVersion] = useState(0);
  const predictions = useApi<TournamentPredictions>(`${base}/predictions`, predictionsVersion);
  const refreshPredictions = useCallback(() => setPredictionsVersion((value) => value + 1), []);

  const load = useCallback(() => apiFetch<TournamentSummary>(base).then(setTournament), [base]);

  useEffect(() => {
    load().catch((cause: unknown) =>
      setAlert(cause instanceof ApiRequestError ? cause.message : NETWORK_ERROR),
    );
  }, [load]);

  // Dernier planning connu : les annonces disent ce qui a changé depuis.
  const knownSchedule = useRef<TournamentSchedule | null>(null);
  const { announce } = announcer;
  useEffect(() => {
    if (!schedule.data) return;
    announce(scheduleAnnouncements(knownSchedule.current, schedule.data));
    knownSchedule.current = schedule.data;
  }, [schedule.data, announce]);

  // Fin du tournoi vécue en direct : elle s'annonce, le podium apparaît dans le résumé.
  const knownStatus = useRef<string | null>(null);
  useEffect(() => {
    if (!tournament) return;
    if (knownStatus.current === 'IN_PROGRESS' && tournament.status === 'COMPLETED') {
      announce(['Le tournoi est terminé : le podium est affiché en haut de la page.'], {
        last: true,
      });
    }
    knownStatus.current = tournament.status;
  }, [tournament, announce]);

  const status = useLive(LIVE_EVENTS.watchTournament, slug, (signal) => {
    if (signal !== 'bracket') setLeaderboardVersion((value) => value + 1);
    // Points accordés : le statut des pronostics a changé aussi.
    refreshPredictions();
    if (signal === 'leaderboard') return;
    setVersion((value) => value + 1);
    // Échec ignoré : l'affichage garde ses données, le prochain signal réessaiera.
    load().catch(() => undefined);
  });

  // Onglet ouvert depuis le résumé : le focus le suit, comme s'il avait été choisi au clavier.
  const focusTab = useRef(false);
  useEffect(() => {
    if (!focusTab.current) return;
    focusTab.current = false;
    document.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus();
  }, [tab]);

  function showTab(next: TabId) {
    focusTab.current = true;
    setTab(next);
  }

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
      <TournamentOverview
        tournament={tournament}
        stages={stages.data}
        schedule={schedule.data}
        account={account}
        myRank={myRank}
        predictions={predictions.data}
        onShowLeaderboard={() => showTab('pronostiqueurs')}
        onShowPredictions={() => showTab('pronostics')}
        version={version}
      />
      <LiveBar status={status} announcer={announcer} />
      <TournamentView
        slug={slug}
        version={version}
        leaderboardVersion={leaderboardVersion}
        announce={announce}
        stages={stages}
        schedule={schedule}
        predictions={predictions}
        loggedIn={loggedIn}
        onPredicted={refreshPredictions}
        tab={tab}
        onTabChange={setTab}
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
