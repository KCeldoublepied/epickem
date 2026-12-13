'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  groupName,
  type Leaderboard,
  type PublicMatch,
  type PublicStage,
  type StageMatches,
  tableRules,
  type TournamentDetail,
} from '@epickem/shared';

import { ApiRequestError, apiFetch, NETWORK_ERROR } from '../../api-client';
import formStyles from '../../tournois/tournament-form.module.css';
import { ordinal, roundLabelOf, slotName } from '../../tournois/voir/[slug]/bracket-model';
import { Podium } from '../../tournois/voir/[slug]/podium';
import { Async, useApi } from '../../use-api';
import styles from './dashboard.module.css';
import { isReady, MatchResult } from './results-section';

/** Nombre de matchs à saisir montrés d'un coup : les suivants sont dans « Matchs et résultats ». */
const READY_SHOWN = 4;

/**
 * Pilotage d'un tournoi lancé : où il en est, les matchs à saisir tout de suite, et les
 * pronostiqueurs. L'organisateur n'a pas à chercher ce qu'il doit faire.
 */
export function ControlPanel({
  tournament,
  onShowResults,
  onResult,
}: {
  tournament: TournamentDetail;
  onShowResults: () => void;
  /** Après chaque résultat : le tournoi a pu se terminer. */
  onResult: () => void;
}) {
  const [version, setVersion] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const loaded = useApi<StageMatches>(`/me/tournaments/${tournament.id}/stages/1/matches`, version);
  const stage = tournament.stages[0];
  const format = stage?.format ?? 'SINGLE_ELIMINATION';
  const table = stage ? tableRules(stage.format, stage.settings) : null;
  const swissRounds = stage?.format === 'SWISS' ? stage.settings.rounds : null;
  const [pairing, setPairing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /** Ronde suisse suivante : tirée par l'organisateur, une fois la ronde finie. */
  async function nextRound(round: number) {
    setPairing(true);
    setError(null);
    try {
      await apiFetch<void>(`/tournaments/${tournament.id}/next-round`, { method: 'POST' });
      setNotice(`Ronde ${round} tirée : les nouveaux matchs sont à saisir ci-dessous.`);
      focusNext.current = true;
      setVersion((value) => value + 1);
    } catch (cause) {
      setError(cause instanceof ApiRequestError ? cause.message : NETWORK_ERROR);
    } finally {
      setPairing(false);
    }
  }

  // Le match saisi quitte la liste : le focus passe au suivant à saisir, sinon il retomberait
  // en haut de la page. Une manche entière se saisit ainsi au clavier, d'affilée.
  const panel = useRef<HTMLElement>(null);
  const focusNext = useRef(false);
  useEffect(() => {
    if (!focusNext.current || !loaded.data) return;
    focusNext.current = false;
    // Le prochain geste : un match à saisir, sinon le tirage de la ronde suivante.
    const target = ['[data-ready] button', '[data-next-round]', '[data-all-matches]']
      .map((selector) => panel.current?.querySelector<HTMLElement>(selector))
      .find(Boolean);
    target?.focus();
  }, [loaded.data]);

  return (
    <section ref={panel} className={styles.panel} aria-labelledby="pilotage-titre">
      <h2 id="pilotage-titre">
        {tournament.status === 'COMPLETED' ? 'Tournoi terminé' : 'Pilotage du tournoi'}
      </h2>
      <div role="status">{notice && <p className={formStyles.success}>{notice}</p>}</div>
      <div role="alert">{error && <p className={formStyles.fieldError}>{error}</p>}</div>
      <Async loaded={loaded} what="les matchs">
        {(data) => (
          <Progress
            data={data}
            format={format}
            table={table}
            swiss={
              swissRounds === null
                ? null
                : { rounds: swissRounds, pairing, onNextRound: (round) => void nextRound(round) }
            }
            tournamentId={tournament.id}
            onShowResults={onShowResults}
            onSaved={(summary) => {
              setNotice(`Résultat enregistré : ${summary}.`);
              focusNext.current = true;
              setVersion((value) => value + 1);
              onResult();
            }}
            onStarted={(versus) => {
              setNotice(`${versus} : match lancé, les pronostics sont fermés.`);
              setVersion((value) => value + 1);
            }}
          />
        )}
      </Async>
      {tournament.visibility !== 'PRIVATE' && (
        <Predictors slug={tournament.slug} version={version} />
      )}
    </section>
  );
}

/**
 * Lance un match (#18) : il passe en cours, et ses pronostics ferment aussitôt. Facultatif : sans
 * lancement, ils ferment à l'heure prévue du match, ou à la saisie du résultat.
 */
function StartMatch({
  tournamentId,
  match,
  versus,
  onStarted,
}: {
  tournamentId: string;
  match: PublicMatch;
  versus: string;
  onStarted: (versus: string) => void;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function start() {
    setPending(true);
    setError(null);
    try {
      await apiFetch<void>(`/tournaments/${tournamentId}/matches/${match.id}/start`, {
        method: 'POST',
      });
      onStarted(versus);
    } catch (cause) {
      setError(cause instanceof ApiRequestError ? cause.message : NETWORK_ERROR);
      setPending(false);
    }
  }

  return (
    <div className={styles.startMatch}>
      <button
        type="button"
        className={styles.small}
        disabled={pending}
        onClick={() => void start()}
      >
        {pending ? 'Lancement…' : 'Lancer le match'}
        <span className={styles.srOnly}> {versus} et fermer ses pronostics</span>
      </button>
      <p role="alert" className={formStyles.fieldError}>
        {error}
      </p>
    </div>
  );
}

function Progress({
  data: { matches, participants },
  format,
  table,
  swiss,
  tournamentId,
  onShowResults,
  onSaved,
  onStarted,
}: {
  /** Match lancé : ses pronostics sont fermés. */
  onStarted: (versus: string) => void;
  data: StageMatches;
  format: TournamentDetail['stages'][number]['format'];
  table: PublicStage['table'];
  /** Ronde suisse : rondes prévues, et tirage de la suivante. */
  swiss: { rounds: number; pairing: boolean; onNextRound: (round: number) => void } | null;
  tournamentId: string;
  onShowResults: () => void;
  onSaved: (summary: string) => void;
}) {
  const byId = useMemo(() => new Map(participants.map((item) => [item.id, item])), [participants]);
  // Les matchs contre un exempt ne se jouent pas : ils ne comptent pas.
  const real = matches.filter(
    (match) => match.status !== 'CANCELLED' && !match.slots.some((slot) => slot.isBye),
  );
  const played = real.filter((match) => match.status === 'COMPLETED').length;
  // Ronde suisse : les rondes à venir ne sont pas encore tirées, mais comptent dans le total.
  const round = Math.max(0, ...matches.map((match) => match.round));
  const total = swiss ? swiss.rounds * Math.floor(participants.length / 2) : real.length;
  const roundDone = played === real.length;
  const canPair = swiss !== null && roundDone && round < swiss.rounds;
  const ready = real.filter(isReady).sort((a, b) => a.round - b.round || a.position - b.position);
  const roundOf = roundLabelOf(format, matches);
  const labelOf = (match: PublicMatch) =>
    (match.groupLabel ? `${groupName(format, match.groupLabel)} · ` : '') + roundOf(match);
  // Plusieurs poules : pas de podium commun, chaque poule a son classement. En FFA, les points
  // de tous les lobbies se comparent : un seul classement.
  const groups =
    format === 'FREE_FOR_ALL' ? 1 : new Set(matches.map((match) => match.groupLabel)).size;

  return (
    <>
      <p className="tabular">
        <strong>
          {swiss && `Ronde ${round} sur ${swiss.rounds} · `}
          {played} match{played > 1 ? 's' : ''} joué{played > 1 ? 's' : ''} sur {total}
        </strong>
        {ready.length > 0 && ` · ${ready.length} à saisir maintenant`}
      </p>
      <progress
        className={styles.progress}
        value={played}
        max={Math.max(total, 1)}
        aria-hidden="true"
      />
      {canPair && (
        <div className={styles.nextRound}>
          <p>
            Ronde {round} terminée. Vérifiez ses résultats : une fois la ronde {round + 1} tirée,
            ils ne se corrigeront plus.
          </p>
          <div>
            <button
              data-next-round
              type="button"
              className={formStyles.submit}
              disabled={swiss.pairing}
              onClick={() => swiss.onNextRound(round + 1)}
            >
              {swiss.pairing ? 'Tirage…' : `Tirer la ronde ${round + 1}`}
            </button>
          </div>
        </div>
      )}
      {real.length > 0 && played === total && groups === 1 && (
        <>
          <h3>Podium</h3>
          <Podium format={format} table={table} matches={matches} participants={byId} />
        </>
      )}
      {ready.length > 0 ? (
        <>
          <h3>À saisir maintenant</h3>
          <ul className={styles.entries} data-ready>
            {ready.slice(0, READY_SHOWN).map((match) => (
              <li key={match.id} className={styles.entry}>
                <div className={styles.matchHeader}>
                  <p className={styles.matchContext}>{labelOf(match)}</p>
                  {match.status === 'LIVE' ? (
                    <span className={styles.liveTag}>En cours · pronostics fermés</span>
                  ) : (
                    <StartMatch
                      tournamentId={tournamentId}
                      match={match}
                      versus={match.slots.map((slot) => slotName(slot, byId)).join(' contre ')}
                      onStarted={onStarted}
                    />
                  )}
                </div>
                <MatchResult
                  tournamentId={tournamentId}
                  format={format}
                  match={match}
                  participants={byId}
                  onSaved={onSaved}
                />
              </li>
            ))}
          </ul>
          {ready.length > READY_SHOWN && (
            <p>
              Et {ready.length - READY_SHOWN} autre{ready.length - READY_SHOWN > 1 ? 's' : ''}.
            </p>
          )}
        </>
      ) : (
        played < real.length &&
        !canPair && (
          <p>Aucun match à saisir pour l’instant : les suivants attendent leurs qualifiés.</p>
        )
      )}
      <div>
        <button
          data-all-matches
          type="button"
          className={formStyles.secondary}
          onClick={onShowResults}
        >
          Tous les matchs et corrections
        </button>
      </div>
    </>
  );
}

/** Aperçu des pronostiqueurs : nombre et premiers du classement du tournoi. */
function Predictors({ slug, version }: { slug: string; version: number }) {
  const loaded = useApi<Leaderboard>(
    `/tournaments/${encodeURIComponent(slug)}/leaderboard?limit=5`,
    version,
  );
  return (
    <>
      <h3>Pronostiqueurs</h3>
      <Async loaded={loaded} what="les pronostiqueurs">
        {({ entries, total }) =>
          total === 0 ? (
            <p>Personne n’a encore marqué de points. Partagez le lien du tournoi !</p>
          ) : (
            <>
              <p className="tabular">
                {total} pronostiqueur{total > 1 ? 's' : ''} classé{total > 1 ? 's' : ''}.
              </p>
              <ol className={styles.entries}>
                {entries.map((entry) => (
                  <li key={entry.userId} className={styles.entry}>
                    <p>
                      <strong>
                        {ordinal(entry.rank)} · {entry.displayName}
                      </strong>
                    </p>
                    <p className="tabular">{entry.points} pts</p>
                  </li>
                ))}
              </ol>
            </>
          )
        }
      </Async>
    </>
  );
}
