'use client';

import Link from 'next/link';
import { useEffect, useState, useSyncExternalStore } from 'react';
import {
  type Leaderboard,
  LIVE_EVENTS,
  type PublicMatch,
  type PublicParticipant,
  groupName,
  type PublicStage,
  type MatchPredictions,
  type ScheduledMatch,
  type StageMatches,
  type TournamentPredictions,
  type TournamentSchedule,
  type TournamentSummary,
} from '@epickem/shared';

import { useLive } from '../../../../live';
import { useApi } from '../../../../use-api';
import { formatDateTime, matchSummary, ordinal, slotName } from '../bracket-model';
import { Podium } from '../podium';
import { defaultStage } from '../tournament-view';
import styles from './projection.module.css';

const LIVE_SHOWN = 4;
const NEXT_SHOWN = 4;
const RESULTS_SHOWN = 4;
const TOP_SHOWN = 8;

/**
 * Ce qui se joue, ce qui arrive, les derniers résultats et les meilleurs pronostiqueurs, lisibles
 * de loin. Rechargé à chaque signal du direct ; aucune animation n'est indispensable, et celles
 * qui restent suivent prefers-reduced-motion.
 */
export function Projection({ slug }: { slug: string }) {
  const base = `/tournaments/${encodeURIComponent(slug)}`;
  const [version, setVersion] = useState(0);
  const [leaderboardVersion, setLeaderboardVersion] = useState(0);
  const tournament = useApi<TournamentSummary>(base, version);
  const schedule = useApi<TournamentSchedule>(`${base}/schedule`, version).data;
  const stages = useApi<PublicStage[]>(`${base}/stages`, version).data;
  const top = useApi<Leaderboard>(
    `${base}/leaderboard?limit=${TOP_SHOWN}`,
    leaderboardVersion,
  ).data;
  const status = useLive(LIVE_EVENTS.watchTournament, slug, (signal) => {
    if (signal !== 'bracket') setLeaderboardVersion((value) => value + 1);
    if (signal !== 'leaderboard') setVersion((value) => value + 1);
  });

  const stage = defaultStage(stages ?? []);
  const completed = tournament.data?.status === 'COMPLETED';
  const finalStage = completed && stage && stage.groups.length === 0 ? stage : undefined;
  const finalMatches = useApi<StageMatches>(
    finalStage ? `${base}/stages/${finalStage.order}/matches` : null,
    version,
  ).data;

  const participants = new Map((schedule?.participants ?? []).map((item) => [item.id, item]));
  const pageUrl = useOrigin() + `/tournois/voir/${slug}`;
  // Répartition du public sur les matchs à venir et en cours (02-H).
  const crowds = new Map(
    (useApi<TournamentPredictions>(`${base}/predictions`, version).data?.matches ?? []).map(
      (entry) => [entry.matchId, entry.crowd],
    ),
  );

  if (tournament.error) {
    return (
      <main className={styles.screen}>
        <p className={styles.message}>{tournament.error}</p>
      </main>
    );
  }

  return (
    <main className={styles.screen}>
      <header className={styles.header}>
        <div>
          <h1 className={styles.title}>{tournament.data?.name ?? 'Chargement…'}</h1>
          {stage && stage.progress.total > 0 && (
            <p className={styles.progressText}>
              {stage.name} · {stage.progress.played} / {stage.progress.total} matchs
            </p>
          )}
        </div>
        <div className={styles.headerSide}>
          <p className={styles.live} data-status={status}>
            {status === 'live' ? 'En direct' : status === 'offline' ? 'Reconnexion…' : 'Connexion…'}
          </p>
          <FullscreenButton />
        </div>
      </header>

      <div className={styles.grid}>
        <div className={styles.column}>
          {finalStage && finalMatches ? (
            <section aria-labelledby="podium-titre">
              <h2 id="podium-titre" className={styles.heading}>
                Podium
              </h2>
              <Podium
                format={finalStage.format}
                table={finalStage.table}
                matches={finalMatches.matches}
                participants={new Map(finalMatches.participants.map((item) => [item.id, item]))}
              />
            </section>
          ) : (
            // Sans match en direct, la place revient aux prochains matchs.
            (schedule?.live.length ?? 0) > 0 && (
              <MatchBlock
                id="en-cours"
                title="En cours"
                matches={schedule?.live.slice(0, LIVE_SHOWN) ?? []}
                participants={participants}
                crowds={crowds}
                empty=""
                live
              />
            )
          )}
          {!completed && (
            <MatchBlock
              id="a-suivre"
              title="À suivre"
              matches={schedule?.upcoming.slice(0, NEXT_SHOWN) ?? []}
              participants={participants}
              crowds={crowds}
              empty="Les prochains matchs attendent leurs qualifiés."
            />
          )}
          <MatchBlock
            id="resultats"
            title="Derniers résultats"
            matches={schedule?.recent.slice(0, RESULTS_SHOWN) ?? []}
            participants={participants}
            empty="Pas encore de résultat."
          />
        </div>

        <aside className={styles.column} aria-labelledby="pronostiqueurs-titre">
          <h2 id="pronostiqueurs-titre" className={styles.heading}>
            Meilleurs pronostiqueurs
          </h2>
          {top && top.entries.length > 0 ? (
            <ol className={styles.ranking}>
              {top.entries.map((entry) => (
                <li key={entry.userId}>
                  <span className={styles.rank} data-podium={entry.rank <= 3 || undefined}>
                    {ordinal(entry.rank)}
                  </span>
                  <span className={styles.name}>{entry.displayName}</span>
                  <span className={styles.points}>{entry.points} pts</span>
                </li>
              ))}
            </ol>
          ) : (
            <p className={styles.empty}>Le classement apparaîtra avec les premiers points.</p>
          )}
          <p className={styles.invite}>
            Pronostiquez sur <strong className={styles.url}>{pageUrl}</strong>
          </p>
        </aside>
      </div>

      <p className={styles.back}>
        <Link href={`/tournois/voir/${slug}`}>Quitter le mode projection</Link>
      </p>
    </main>
  );
}

function MatchBlock({
  id,
  title,
  matches,
  participants,
  empty,
  live = false,
  crowds,
}: {
  id: string;
  title: string;
  matches: ScheduledMatch[];
  participants: ReadonlyMap<string, PublicParticipant>;
  empty: string;
  live?: boolean;
  /** Répartition des pronostics du public, par match. */
  crowds?: ReadonlyMap<string, MatchPredictions['crowd']>;
}) {
  return (
    <section aria-labelledby={`${id}-titre`}>
      <h2 id={`${id}-titre`} className={styles.heading}>
        {title}
      </h2>
      {matches.length === 0 ? (
        <p className={styles.empty}>{empty}</p>
      ) : (
        <ul className={styles.matches}>
          {matches.map((match) => (
            <li key={match.id} className={styles.match} data-live={live || undefined}>
              <MatchLine match={match} participants={participants} />
              <CrowdLine crowd={crowds?.get(match.id)} match={match} participants={participants} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function MatchLine({
  match,
  participants,
}: {
  match: ScheduledMatch | PublicMatch;
  participants: ReadonlyMap<string, PublicParticipant>;
}) {
  const [a, b] = match.slots;
  const done = match.status === 'COMPLETED';
  const context =
    'stage' in match
      ? `${match.stage.name}${match.groupLabel ? ` · ${groupName(match.stage.format, match.groupLabel)}` : ''}`
      : '';
  if (match.slots.length > 2) {
    return (
      <>
        <p className={styles.context}>{context}</p>
        <p>{matchSummary(match, participants)}</p>
      </>
    );
  }
  return (
    <>
      <p className={styles.context}>
        {context}
        {!done && match.scheduledAt && ` · ${formatDateTime(match.scheduledAt)}`}
      </p>
      <p className={styles.versus}>
        <span data-winner={a?.isWinner || undefined}>{slotName(a, participants)}</span>
        <span className={styles.score}>
          {done ? `${a?.score ?? ''} – ${b?.score ?? ''}` : 'contre'}
        </span>
        <span data-winner={b?.isWinner || undefined}>{slotName(b, participants)}</span>
      </p>
    </>
  );
}

/** « Le public : 62 % Karmine Corp · 38 % Vitality (13 pronostics) ». */
function CrowdLine({
  crowd,
  match,
  participants,
}: {
  crowd: MatchPredictions['crowd'] | undefined;
  match: ScheduledMatch;
  participants: ReadonlyMap<string, PublicParticipant>;
}) {
  if (!crowd || crowd.total === 0) return null;
  const shares = match.slots
    .flatMap((slot) => (slot.participantId ? [slot.participantId] : []))
    .map((participantId) => ({
      name: participants.get(participantId)?.displayName ?? 'Inconnu',
      share: Math.round(((crowd.picks[participantId] ?? 0) / crowd.total) * 100),
    }))
    .sort((a, b) => b.share - a.share)
    .slice(0, 3);
  return (
    <p className={styles.crowd}>
      Le public : {shares.map(({ name, share }) => `${share} % ${name}`).join(' · ')} ({crowd.total}{' '}
      pronostic{crowd.total > 1 ? 's' : ''})
    </p>
  );
}

/** Plein écran du navigateur, s'il le permet, et retour à l'affichage normal. */
function FullscreenButton() {
  const [fullscreen, setFullscreen] = useState(false);
  useEffect(() => {
    const sync = () => setFullscreen(document.fullscreenElement !== null);
    document.addEventListener('fullscreenchange', sync);
    return () => document.removeEventListener('fullscreenchange', sync);
  }, []);
  // En plein écran, le bouton reste pour en sortir : Échap n'est pas une évidence pour tous.
  return (
    <button
      type="button"
      className={styles.fullscreen}
      aria-keyshortcuts={fullscreen ? 'Escape' : undefined}
      onClick={() =>
        void (fullscreen
          ? document.exitFullscreen?.()
          : document.documentElement.requestFullscreen?.())
      }
    >
      {fullscreen ? 'Quitter le plein écran (Échap)' : 'Plein écran'}
    </button>
  );
}

/** Adresse du site vue par le navigateur (vide au rendu serveur), pour inviter la salle. */
function useOrigin(): string {
  return useSyncExternalStore(
    () => () => undefined,
    () => window.location.host,
    () => '',
  );
}
