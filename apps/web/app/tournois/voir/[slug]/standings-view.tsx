import { useMemo } from 'react';
import type { PublicMatch, PublicParticipant, PublicStage } from '@epickem/shared';
import { eliminationStandings, tableStandings } from '@epickem/tournament-engine';

import { isElimination, ordinal } from './bracket-model';
import styles from './tournament-view.module.css';

interface StandingsViewProps {
  stage: PublicStage;
  /** Poule affichée, s'il y en a. */
  group: string | null;
  matches: PublicMatch[];
  participants: ReadonlyMap<string, PublicParticipant>;
  followed: string | null;
}

/** Classement de la phase (ou de la poule), recalculé à partir de ses résultats. */
export function StandingsView({
  stage,
  group,
  matches,
  participants,
  followed,
}: StandingsViewProps) {
  const name = (id: string) => participants.get(id)?.displayName ?? 'Inconnu';
  const caption = `Classement · ${stage.name}${group ? ` · Poule ${group}` : ''}`;
  const elimination = isElimination(stage.format);
  // Une poule est terminée quand tous ses matchs le sont, même si la phase continue ailleurs.
  const completed =
    stage.status === 'COMPLETED' ||
    (matches.length > 0 &&
      matches.every((match) => match.status !== 'SCHEDULED' && match.status !== 'LIVE'));

  const standings = useMemo(
    () => (elimination ? eliminationStandings(matches, completed) : null),
    [elimination, matches, completed],
  );
  const table = useMemo(
    () =>
      elimination ? null : tableStandings(matches, stage.table?.points, stage.table?.tieBreaker),
    [elimination, matches, stage.table],
  );

  if ((standings ?? table ?? []).length === 0) {
    return <p className={styles.empty}>Le classement apparaîtra avec les premiers matchs.</p>;
  }

  const followTag = (id: string) =>
    id === followed ? <span className={styles.followTag}> ★ suivi</span> : null;

  if (standings) {
    return (
      <div className={styles.tableWrap}>
        <table className={styles.table}>
          <caption className={styles.caption}>{caption}</caption>
          <thead>
            <tr>
              <th scope="col">Place</th>
              <th scope="col">Participant</th>
              <th scope="col">
                <abbr title="Victoires">V</abbr>
              </th>
              <th scope="col">
                <abbr title="Défaites">D</abbr>
              </th>
            </tr>
          </thead>
          <tbody>
            {standings.map((row) => (
              <tr
                key={row.participantId}
                data-followed={row.participantId === followed || undefined}
              >
                <td className={`${styles.place} tabular`} data-podium={podium(row.placement)}>
                  {row.placement === null
                    ? completed
                      ? 'Qualifié'
                      : 'En lice'
                    : ordinal(row.placement)}
                </td>
                <th scope="row" className={styles.rowHeader}>
                  {name(row.participantId)}
                  {followTag(row.participantId)}
                </th>
                <td className="tabular">{row.wins}</td>
                <td className="tabular">{row.losses}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  return (
    <div className={styles.tableWrap}>
      <table className={styles.table}>
        <caption className={styles.caption}>{caption}</caption>
        <thead>
          <tr>
            <th scope="col">Rang</th>
            <th scope="col">Participant</th>
            <th scope="col">
              <abbr title="Matchs joués">J</abbr>
            </th>
            <th scope="col">
              <abbr title="Victoires">V</abbr>
            </th>
            <th scope="col">
              <abbr title="Nuls">N</abbr>
            </th>
            <th scope="col">
              <abbr title="Défaites">D</abbr>
            </th>
            <th scope="col">
              <abbr title="Différence de manches">+/-</abbr>
            </th>
            <th scope="col">
              <abbr title="Points">Pts</abbr>
            </th>
          </tr>
        </thead>
        <tbody>
          {(table ?? []).map((row) => (
            <tr key={row.participantId} data-followed={row.participantId === followed || undefined}>
              <td className={`${styles.place} tabular`} data-podium={podium(row.rank)}>
                {ordinal(row.rank)}
              </td>
              <th scope="row" className={styles.rowHeader}>
                {name(row.participantId)}
                {followTag(row.participantId)}
              </th>
              <td className="tabular">{row.played}</td>
              <td className="tabular">{row.wins}</td>
              <td className="tabular">{row.draws}</td>
              <td className="tabular">{row.losses}</td>
              <td className="tabular">{signed(row.scoreFor - row.scoreAgainst)}</td>
              <td className="tabular">
                <strong>{row.points}</strong>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const signed = (value: number) => (value > 0 ? `+${value}` : String(value));

/** Podium marqué en plus du texte de la place : la couleur n'est jamais seule. */
const podium = (place: number | null) => (place !== null && place <= 3 ? String(place) : undefined);
