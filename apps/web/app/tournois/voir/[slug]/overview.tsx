'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import type {
  Leaderboard,
  PublicMatch,
  PublicStage,
  StageMatches,
  TournamentPredictions,
  TournamentSchedule,
  TournamentSummary,
  UserProfile,
} from '@epickem/shared';

import { useApi } from '../../../use-api';
import { formatDateTime, matchSummary, ordinal, slotName } from './bracket-model';
import { Podium } from './podium';
import { defaultStage } from './tournament-view';
import styles from './tournament-view.module.css';

/**
 * Résumé en tête de la page d'un tournoi : où il en est, ce qui se joue, et la place du
 * spectateur connecté. De quoi comprendre la page sans ouvrir un onglet.
 */
export function TournamentOverview({
  tournament,
  stages,
  schedule,
  account,
  myRank,
  predictions,
  onShowLeaderboard,
  onShowPredictions,
  version,
}: {
  /** Incrémentée quand les résultats changent. */
  version: number;
  tournament: TournamentSummary;
  stages: PublicStage[] | undefined;
  schedule: TournamentSchedule | undefined;
  account: UserProfile | undefined;
  myRank: Leaderboard | undefined;
  predictions: TournamentPredictions | undefined;
  onShowLeaderboard: () => void;
  onShowPredictions: () => void;
}) {
  // Matchs ouverts que le compte n'a pas encore pronostiqués.
  const toPredict =
    predictions?.matches.filter((entry) => !entry.locked && !entry.mine).length ?? 0;
  const participants = new Map((schedule?.participants ?? []).map((item) => [item.id, item]));
  const versus = (match: PublicMatch) =>
    `${slotName(match.slots[0], participants)} contre ${slotName(match.slots[1], participants)}`;
  const isOrganizer = account !== undefined && account.id === tournament.organizer?.id;
  const stage = defaultStage(stages ?? []);
  const live = schedule?.live[0];
  const next = schedule?.upcoming[0];
  const last = schedule?.recent[0];
  // Tournoi terminé : le podium de la dernière phase, sauf si elle se joue en poules.
  const finalStage =
    tournament.status === 'COMPLETED' && stage && stage.groups.length === 0 ? stage : undefined;
  const finalMatches = useApi<StageMatches>(
    finalStage
      ? `/tournaments/${encodeURIComponent(tournament.slug)}/stages/${finalStage.order}/matches`
      : null,
    version,
  ).data;

  return (
    <section className={styles.overview} aria-labelledby="resume-titre">
      <div className={styles.overviewHeading}>
        <h2 id="resume-titre" className={styles.viewTitle}>
          {finalStage ? 'Résultats' : 'En bref'}
        </h2>
        <div className={styles.overviewActions}>
          <Link
            href={`/tournois/voir/${tournament.slug}/direct`}
            className={styles.secondaryAction}
          >
            Mode projection
          </Link>
          {isOrganizer && (
            <Link href={`/mes-tournois/${tournament.id}`} className={styles.manage}>
              Gérer ce tournoi
            </Link>
          )}
        </div>
      </div>
      {finalStage && finalMatches && (
        <Podium
          format={finalStage.format}
          table={finalStage.table}
          matches={finalMatches.matches}
          participants={new Map(finalMatches.participants.map((item) => [item.id, item]))}
        />
      )}
      <dl className={styles.tiles}>
        {tournament.status === 'REGISTRATION' ? (
          <Tile label="Lancement">
            {tournament.startsAt
              ? `Prévu le ${formatDateTime(tournament.startsAt)}.`
              : 'Date à venir.'}{' '}
            L’arbre sera publié au lancement.
          </Tile>
        ) : (
          stage &&
          stage.progress.total > 0 && (
            <Tile label="Avancement">
              <span className="tabular">
                {stage.progress.played} match{stage.progress.played > 1 ? 's' : ''} joué
                {stage.progress.played > 1 ? 's' : ''} sur {stage.progress.total}
              </span>
              {/* Barre décorative : le texte au-dessus dit déjà tout. */}
              <progress
                className={styles.progress}
                value={stage.progress.played}
                max={stage.progress.total}
                aria-hidden="true"
              />
            </Tile>
          )
        )}
        {live ? (
          <Tile label="En direct">{versus(live)}</Tile>
        ) : (
          next && (
            <Tile label="Prochain match">
              {versus(next)}
              {next.scheduledAt && (
                <span className={styles.muted}> · {formatDateTime(next.scheduledAt)}</span>
              )}
            </Tile>
          )
        )}
        {last && <Tile label="Dernier résultat">{matchSummary(last, participants)}</Tile>}
        <Tile label="Mes pronostics">
          {account && !predictions?.isOrganizer && toPredict > 0 && (
            <>
              <button type="button" className={styles.linkButton} onClick={onShowPredictions}>
                {toPredict} match{toPredict > 1 ? 's' : ''} à pronostiquer
              </button>
              <br />
            </>
          )}
          {!account ? (
            <>
              <Link
                href={`/connexion?retour=${encodeURIComponent(`/tournois/voir/${tournament.slug}`)}`}
              >
                Connectez-vous
              </Link>{' '}
              pour pronostiquer et suivre votre place au classement.
            </>
          ) : myRank?.me ? (
            <>
              <strong>{ordinal(myRank.me.rank)}</strong> sur {myRank.total}, {myRank.me.points} pts.{' '}
              <button type="button" className={styles.linkButton} onClick={onShowLeaderboard}>
                Voir le classement
              </button>
            </>
          ) : (
            <>
              Pas encore de points dans ce tournoi.{' '}
              <button type="button" className={styles.linkButton} onClick={onShowLeaderboard}>
                Voir le classement
              </button>
            </>
          )}
        </Tile>
      </dl>
    </section>
  );
}

function Tile({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className={styles.tile}>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}
