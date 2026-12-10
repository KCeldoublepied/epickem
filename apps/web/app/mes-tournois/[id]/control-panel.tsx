'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  type Leaderboard,
  type PublicMatch,
  type PublicStage,
  type StageMatches,
  tableRules,
  type TournamentDetail,
} from '@epickem/shared';

import formStyles from '../../tournois/tournament-form.module.css';
import { ordinal, roundLabelOf } from '../../tournois/voir/[slug]/bracket-model';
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

  // Le match saisi quitte la liste : le focus passe au suivant à saisir, sinon il retomberait
  // en haut de la page. Une manche entière se saisit ainsi au clavier, d'affilée.
  const panel = useRef<HTMLElement>(null);
  const focusNext = useRef(false);
  useEffect(() => {
    if (!focusNext.current || !loaded.data) return;
    focusNext.current = false;
    const next = panel.current?.querySelector<HTMLElement>('[data-ready] button');
    (next ?? panel.current?.querySelector<HTMLElement>('[data-all-matches]'))?.focus();
  }, [loaded.data]);

  return (
    <section ref={panel} className={styles.panel} aria-labelledby="pilotage-titre">
      <h2 id="pilotage-titre">
        {tournament.status === 'COMPLETED' ? 'Tournoi terminé' : 'Pilotage du tournoi'}
      </h2>
      <div role="status">{notice && <p className={formStyles.success}>{notice}</p>}</div>
      <Async loaded={loaded} what="les matchs">
        {(data) => (
          <Progress
            data={data}
            format={format}
            table={table}
            tournamentId={tournament.id}
            onShowResults={onShowResults}
            onSaved={(summary) => {
              setNotice(`Résultat enregistré : ${summary}.`);
              focusNext.current = true;
              setVersion((value) => value + 1);
              onResult();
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

function Progress({
  data: { matches, participants },
  format,
  table,
  tournamentId,
  onShowResults,
  onSaved,
}: {
  data: StageMatches;
  format: TournamentDetail['stages'][number]['format'];
  table: PublicStage['table'];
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
  const ready = real.filter(isReady).sort((a, b) => a.round - b.round || a.position - b.position);
  const roundOf = roundLabelOf(format, matches);
  const labelOf = (match: PublicMatch) =>
    (match.groupLabel ? `Poule ${match.groupLabel} · ` : '') + roundOf(match);
  // Plusieurs poules : pas de podium commun, chaque poule a son classement.
  const groups = new Set(matches.map((match) => match.groupLabel)).size;

  return (
    <>
      <p className="tabular">
        <strong>
          {played} match{played > 1 ? 's' : ''} joué{played > 1 ? 's' : ''} sur {real.length}
        </strong>
        {ready.length > 0 && ` · ${ready.length} à saisir maintenant`}
      </p>
      <progress
        className={styles.progress}
        value={played}
        max={Math.max(real.length, 1)}
        aria-hidden="true"
      />
      {real.length > 0 && played === real.length && groups === 1 && (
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
                <p className={styles.matchContext}>{labelOf(match)}</p>
                <MatchResult
                  tournamentId={tournamentId}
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
        played < real.length && (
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
