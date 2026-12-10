import {
  groupName,
  type PublicParticipant,
  type ScheduledMatch,
  type TournamentSchedule,
} from '@epickem/shared';

import {
  formatDateTime,
  matchStatusText,
  matchSummary,
  scoreText,
  slotName,
} from './bracket-model';
import styles from './tournament-view.module.css';

/** Planning : matchs en cours, prochains matchs et derniers résultats, toutes phases confondues. */
export function ScheduleView({ schedule }: { schedule: TournamentSchedule }) {
  const participants = new Map(schedule.participants.map((item) => [item.id, item]));
  const lists = [
    { key: 'live', title: 'En direct', matches: schedule.live, empty: 'Aucun match en cours.' },
    {
      key: 'upcoming',
      title: 'À venir',
      matches: schedule.upcoming,
      empty: 'Aucun match à venir dont les adversaires sont connus.',
    },
    {
      key: 'recent',
      title: 'Derniers résultats',
      matches: schedule.recent,
      empty: 'Aucun résultat pour le moment.',
    },
  ];

  return (
    <div className={styles.schedule}>
      {lists.map((list) => (
        <section
          key={list.key}
          aria-labelledby={`planning-${list.key}`}
          className={styles.scheduleList}
        >
          <h3 id={`planning-${list.key}`} className={styles.sectionTitle}>
            {list.title} <span className={`${styles.count} tabular`}>{list.matches.length}</span>
          </h3>
          {list.matches.length === 0 ? (
            <p className={styles.empty}>{list.empty}</p>
          ) : (
            <ol className={styles.scheduleItems}>
              {list.matches.map((match) => (
                <ScheduleItem key={match.id} match={match} participants={participants} />
              ))}
            </ol>
          )}
        </section>
      ))}
    </div>
  );
}

function ScheduleItem({
  match,
  participants,
}: {
  match: ScheduledMatch;
  participants: ReadonlyMap<string, PublicParticipant>;
}) {
  const [a, b] = match.slots;
  const when = match.completedAt ?? match.startedAt ?? match.scheduledAt;
  const context = [
    match.stage.name,
    match.groupLabel && groupName(match.stage.format, match.groupLabel),
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <li className={styles.scheduleItem} data-status={match.status}>
      <p className={styles.scheduleContext}>
        <span>{context}</span>
        {when && match.status !== 'SCHEDULED' && (
          <time dateTime={when} className="tabular">
            {formatDateTime(when)}
          </time>
        )}
      </p>
      {match.stage.format === 'FREE_FOR_ALL' ? (
        // Partie FFA : le classement, ou les participants du lobby.
        <p>{matchSummary(match, participants)}</p>
      ) : (
        <p className={styles.versus}>
          <span data-winner={a?.isWinner === true || undefined}>
            {slotName(a, participants)}
            {a?.isWinner && <span className={styles.winnerTag}> ✓</span>}
          </span>
          <span className={`${styles.versusScore} tabular`}>
            {match.status === 'SCHEDULED' ? (
              <span className={styles.srOnly}>contre</span>
            ) : (
              `${scoreText(a) || '0'} – ${scoreText(b) || '0'}`
            )}
            {match.status === 'SCHEDULED' && <span aria-hidden="true">vs</span>}
          </span>
          <span data-winner={b?.isWinner === true || undefined}>
            {slotName(b, participants)}
            {b?.isWinner && <span className={styles.winnerTag}> ✓</span>}
          </span>
        </p>
      )}
      <p className={styles.scheduleStatus}>
        <span className={styles.matchStatus} data-status={match.status}>
          {match.status === 'LIVE' && <span className={styles.liveDot} aria-hidden="true" />}
          {matchStatusText(match)}
        </span>
        {match.bestOf > 1 && <span className={styles.muted}> · BO{match.bestOf}</span>}
      </p>
    </li>
  );
}
