'use client';

import { useEffect, useRef, useState } from 'react';
import { LEADERBOARD_PAGE_SIZE, type Leaderboard, type LeaderboardEntry } from '@epickem/shared';

import { ordinal } from '../tournois/voir/[slug]/bracket-model';
import styles from '../tournois/voir/[slug]/tournament-view.module.css';
import { Async, useApi } from '../use-api';

const points = (value: number) => `${value} point${Math.abs(value) > 1 ? 's' : ''}`;

const sameSpot = (a: LeaderboardEntry | null, b: LeaderboardEntry | null) =>
  a?.rank === b?.rank && a?.points === b?.points;

/**
 * Classement des pronostiqueurs (#20), page par page. Rechargé quand `version` change (temps
 * réel, #21) ; si la place du compte connecté bouge, elle est annoncée.
 *
 * À changer de classement, changer aussi la `key` du composant : la pagination repart du début.
 */
export function LeaderboardView({
  path,
  version,
  caption,
  announce,
}: {
  /** Route de l'API, avec ses paramètres éventuels : `/leaderboards?season=…`. */
  path: string;
  version: number;
  caption: string;
  announce: (messages: string[]) => void;
}) {
  const [offset, setOffset] = useState(0);
  const query = new URLSearchParams({
    limit: String(LEADERBOARD_PAGE_SIZE),
    offset: String(offset),
  });
  const loaded = useApi<Leaderboard>(`${path}${path.includes('?') ? '&' : '?'}${query}`, version);

  // undefined : pas encore chargé, rien à comparer.
  const previousMe = useRef<LeaderboardEntry | null | undefined>(undefined);
  const me = loaded.data?.me;
  useEffect(() => {
    if (me === undefined) return;
    if (previousMe.current !== undefined && me && !sameSpot(previousMe.current, me)) {
      announce([
        `Classement des pronostiqueurs : vous êtes ${ordinal(me.rank)}, ${points(me.points)}.`,
      ]);
    }
    previousMe.current = me;
  }, [me, announce]);

  return (
    <Async loaded={loaded} what="le classement">
      {({ entries, total, me: mine }) => {
        if (total === 0) {
          return (
            <p className={styles.empty}>
              Aucun point pour l’instant : le classement apparaîtra avec les premiers pronostics
              résolus.
            </p>
          );
        }
        const first = offset + 1;
        const last = offset + entries.length;
        return (
          <div className={styles.leaderboard}>
            {mine && (
              <p className={styles.myRank}>
                Votre place : <strong>{ordinal(mine.rank)}</strong> sur {total},{' '}
                {points(mine.points)}.
              </p>
            )}
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <caption className={styles.caption}>{caption}</caption>
                <thead>
                  <tr>
                    <th scope="col">Rang</th>
                    <th scope="col">Pronostiqueur</th>
                    <th scope="col">Points</th>
                  </tr>
                </thead>
                <tbody>
                  {entries.map((entry) => {
                    const isMe = entry.userId === mine?.userId;
                    return (
                      <tr key={entry.userId} data-followed={isMe || undefined}>
                        <td
                          className={`${styles.place} tabular`}
                          data-podium={entry.rank <= 3 ? String(entry.rank) : undefined}
                        >
                          {ordinal(entry.rank)}
                        </td>
                        <th scope="row" className={styles.rowHeader}>
                          {entry.displayName}{' '}
                          <span className={styles.muted}>@{entry.username}</span>
                          {isMe && <span className={styles.followTag}> (vous)</span>}
                        </th>
                        <td className="tabular">
                          <strong>{entry.points}</strong>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {total > LEADERBOARD_PAGE_SIZE && (
              <nav aria-label="Pages du classement" className={styles.pager}>
                <button
                  type="button"
                  className={styles.phase}
                  disabled={offset === 0}
                  onClick={() => setOffset(Math.max(0, offset - LEADERBOARD_PAGE_SIZE))}
                >
                  Précédents
                </button>
                <p className="tabular">
                  {first} à {last} sur {total}
                </p>
                <button
                  type="button"
                  className={styles.phase}
                  disabled={last >= total}
                  onClick={() => setOffset(offset + LEADERBOARD_PAGE_SIZE)}
                >
                  Suivants
                </button>
              </nav>
            )}
          </div>
        );
      }}
    </Async>
  );
}
