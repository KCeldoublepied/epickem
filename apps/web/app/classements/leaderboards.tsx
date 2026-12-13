'use client';

import { useId, useState } from 'react';
import { LIVE_EVENTS, type SeasonSummary } from '@epickem/shared';

import { useLive } from '../live';
import { LiveBar, useAnnouncer } from '../live-bar';
import styles from '../tournois/voir/[slug]/tournament-view.module.css';
import { useApi } from '../use-api';
import { LeaderboardView } from './leaderboard-view';

/** Classement général ou d'une saison, mis à jour en direct (#20, #21). */
export function Leaderboards() {
  const id = useId();
  const [season, setSeason] = useState('');
  const [version, setVersion] = useState(0);
  const announcer = useAnnouncer();
  // Sans saison, la liste n'apparaît pas : le classement général suffit.
  const seasons = useApi<SeasonSummary[]>('/seasons', 0).data ?? [];
  const status = useLive(LIVE_EVENTS.watchLeaderboards, undefined, () =>
    setVersion((value) => value + 1),
  );

  const selected = seasons.find((item) => item.id === season);
  const path = selected
    ? `/leaderboards?${new URLSearchParams({ season: selected.id })}`
    : '/leaderboards';

  return (
    <section className={styles.view} aria-labelledby={`${id}-titre`}>
      <h2 id={`${id}-titre`} className={styles.viewTitle}>
        {selected ? `Classement : ${selected.name}` : 'Classement général'}
      </h2>
      <LiveBar status={status} announcer={announcer} />
      {seasons.length > 0 && (
        <div className={styles.toolbar}>
          <div className={styles.field}>
            <label htmlFor={`${id}-saison`}>Classement</label>
            <select
              id={`${id}-saison`}
              className={styles.input}
              value={selected?.id ?? ''}
              onChange={(event) => setSeason(event.target.value)}
            >
              <option value="">Général</option>
              {seasons.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </div>
        </div>
      )}
      <LeaderboardView
        key={path}
        path={path}
        version={version}
        caption={
          selected ? `Pronostiqueurs, ${selected.name}` : 'Pronostiqueurs, tous tournois publics'
        }
        announce={announcer.announce}
      />
    </section>
  );
}
