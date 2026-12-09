'use client';

import { type KeyboardEvent, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  type PublicParticipant,
  type PublicStage,
  STAGE_FORMAT_LABELS,
  type StageMatches,
  type TournamentSchedule,
} from '@epickem/shared';

import { ApiRequestError, apiFetch, NETWORK_ERROR } from '../../../api-client';
import { bracketSections, byName } from './bracket-model';
import { BracketView } from './bracket-view';
import { MatchList } from './match-list';
import { ParticipantsView } from './participants-view';
import { ScheduleView } from './schedule-view';
import { StandingsView } from './standings-view';
import styles from './tournament-view.module.css';

const TABS = [
  { id: 'arbre', label: 'Arbre' },
  { id: 'matchs', label: 'Matchs par tour' },
  { id: 'classement', label: 'Classement' },
  { id: 'planning', label: 'Planning' },
  { id: 'participants', label: 'Participants' },
] as const;
type TabId = (typeof TABS)[number]['id'];

/** Onglets qui montrent une phase : on y choisit la phase, la poule et le participant suivi. */
const STAGE_TABS: TabId[] = ['arbre', 'matchs', 'classement'];

const STAGE_STATUS_LABELS: Record<PublicStage['status'], string> = {
  PENDING: 'À venir',
  IN_PROGRESS: 'En cours',
  COMPLETED: 'Terminée',
};

interface Loaded<T> {
  data?: T;
  error?: string;
}

/** Données de l'API pour `path` ; rien n'est chargé tant que `path` est null. */
function useApi<T>(path: string | null, version: number): Loaded<T> {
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

/** Phase montrée d'abord : celle en cours, sinon la dernière qui a des matchs. */
function defaultStage(stages: PublicStage[]): PublicStage | undefined {
  return (
    stages.find((stage) => stage.status === 'IN_PROGRESS' && stage.matchCount > 0) ??
    [...stages].reverse().find((stage) => stage.matchCount > 0) ??
    stages[0]
  );
}

/**
 * Déroulé public d'un tournoi (#22) : arbre graphique et sa vue alternative en tableaux,
 * classements, planning et participants. Les onglets suivent le motif WAI-ARIA : flèches,
 * Début et Fin pour passer d'un onglet à l'autre, Tab pour entrer dans le contenu.
 */
export function TournamentView({ slug, version }: { slug: string; version: number }) {
  const base = `/tournaments/${encodeURIComponent(slug)}`;
  const id = useId();
  const [tab, setTab] = useState<TabId>('arbre');
  const [stageOrder, setStageOrder] = useState<number | null>(null);
  const [group, setGroup] = useState<string | null>(null);
  const [followed, setFollowed] = useState<string | null>(null);
  const tabRefs = useRef(new Map<TabId, HTMLButtonElement>());

  const stages = useApi<PublicStage[]>(`${base}/stages`, version);
  const stage =
    stages.data?.find((item) => item.order === stageOrder) ?? defaultStage(stages.data ?? []);
  const activeGroup = stage?.groups.length
    ? group !== null && stage.groups.includes(group)
      ? group
      : (stage.groups[0] ?? null)
    : null;
  const showsStage = STAGE_TABS.includes(tab);
  const matchesPath =
    stage && stage.matchCount > 0 && showsStage
      ? `${base}/stages/${stage.order}/matches` +
        (activeGroup === null ? '' : `?${new URLSearchParams({ group: activeGroup })}`)
      : null;
  const stageMatches = useApi<StageMatches>(matchesPath, version);
  const schedule = useApi<TournamentSchedule>(
    tab === 'planning' ? `${base}/schedule` : null,
    version,
  );
  const participants = useApi<PublicParticipant[]>(
    tab === 'participants' ? `${base}/participants` : null,
    version,
  );

  const participantMap = useMemo(
    () => new Map((stageMatches.data?.participants ?? []).map((item) => [item.id, item])),
    [stageMatches.data],
  );
  const sections = useMemo(
    () =>
      stage && stageMatches.data ? bracketSections(stage.format, stageMatches.data.matches) : [],
    [stage, stageMatches.data],
  );
  const followable = useMemo(
    () => [...(stageMatches.data?.participants ?? [])].sort(byName),
    [stageMatches.data],
  );
  const followedHere = followed !== null && participantMap.has(followed) ? followed : null;

  function handleTabKey(event: KeyboardEvent<HTMLButtonElement>) {
    const index = TABS.findIndex((item) => item.id === tab);
    const target = {
      ArrowRight: (index + 1) % TABS.length,
      ArrowLeft: (index - 1 + TABS.length) % TABS.length,
      Home: 0,
      End: TABS.length - 1,
    }[event.key];
    if (target === undefined) return;
    event.preventDefault();
    const next = TABS[target];
    if (!next) return;
    setTab(next.id);
    tabRefs.current.get(next.id)?.focus();
  }

  const panel = () => {
    if (tab === 'planning') {
      return (
        <Async loaded={schedule} what="le planning">
          {(data) => <ScheduleView schedule={data} />}
        </Async>
      );
    }
    if (tab === 'participants') {
      return (
        <Async loaded={participants} what="les participants">
          {(data) => <ParticipantsView participants={data} />}
        </Async>
      );
    }
    if (stages.error) return <ErrorAlert message={stages.error} />;
    if (!stages.data) return <Loading what="les phases" />;
    if (!stage) {
      return (
        <p className={styles.empty}>
          Les phases de ce tournoi seront présentées ici dès que l’organisation les aura définies.
        </p>
      );
    }
    return (
      <>
        <div className={styles.toolbar}>
          {stage.groups.length > 1 && (
            <div className={styles.field}>
              <label htmlFor={`${id}-poule`}>Poule</label>
              <select
                id={`${id}-poule`}
                className={styles.input}
                value={activeGroup ?? ''}
                onChange={(event) => setGroup(event.target.value)}
              >
                {stage.groups.map((label) => (
                  <option key={label} value={label}>
                    Poule {label}
                  </option>
                ))}
              </select>
            </div>
          )}
          {followable.length > 0 && (
            <div className={styles.field}>
              <label htmlFor={`${id}-suivi`}>Suivre un participant</label>
              <select
                id={`${id}-suivi`}
                className={styles.input}
                value={followedHere ?? ''}
                onChange={(event) => setFollowed(event.target.value || null)}
              >
                <option value="">Personne</option>
                {followable.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.displayName}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
        {stage.matchCount === 0 ? (
          <p className={styles.empty}>
            L’arbre de « {stage.name} » sera publié au lancement de la phase.
          </p>
        ) : (
          <Async loaded={stageMatches} what="les matchs">
            {(data) =>
              tab === 'arbre' ? (
                <BracketView
                  sections={sections}
                  participants={participantMap}
                  followed={followedHere}
                />
              ) : tab === 'matchs' ? (
                <MatchList
                  sections={sections}
                  participants={participantMap}
                  followed={followedHere}
                />
              ) : (
                <StandingsView
                  stage={stage}
                  group={activeGroup}
                  matches={data.matches}
                  participants={participantMap}
                  followed={followedHere}
                />
              )
            }
          </Async>
        )}
      </>
    );
  };

  return (
    <section className={styles.view} aria-labelledby={`${id}-titre`}>
      <h2 id={`${id}-titre`} className={styles.viewTitle}>
        Déroulé du tournoi
      </h2>

      {showsStage && stages.data && stages.data.length > 1 && (
        <nav aria-label="Phases du tournoi">
          <ol className={styles.phases}>
            {stages.data.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  className={styles.phase}
                  aria-pressed={item.id === stage?.id}
                  onClick={() => {
                    setStageOrder(item.order);
                    setGroup(null);
                  }}
                >
                  <span className={styles.phaseName}>{item.name}</span>
                  <span className={styles.phaseMeta}>
                    {STAGE_FORMAT_LABELS[item.format]} · {STAGE_STATUS_LABELS[item.status]}
                  </span>
                </button>
              </li>
            ))}
          </ol>
        </nav>
      )}

      <div role="tablist" aria-label="Vues du tournoi" className={styles.tabs}>
        {TABS.map((item) => (
          <button
            key={item.id}
            ref={(element) => {
              if (element) tabRefs.current.set(item.id, element);
            }}
            type="button"
            role="tab"
            id={`${id}-onglet-${item.id}`}
            aria-selected={tab === item.id}
            aria-controls={`${id}-panneau`}
            tabIndex={tab === item.id ? 0 : -1}
            className={styles.tab}
            onClick={() => setTab(item.id)}
            onKeyDown={handleTabKey}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div
        role="tabpanel"
        id={`${id}-panneau`}
        aria-labelledby={`${id}-onglet-${tab}`}
        className={styles.panel}
      >
        {panel()}
      </div>
    </section>
  );
}

function Async<T>({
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

function Loading({ what }: { what: string }) {
  return (
    <p className={styles.empty} role="status">
      Chargement de {what}…
    </p>
  );
}

function ErrorAlert({ message }: { message: string }) {
  return (
    <div role="alert" className={styles.alert}>
      <p>{message}</p>
    </div>
  );
}
