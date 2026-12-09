import { useId, useState } from 'react';
import type { PublicParticipant } from '@epickem/shared';

import styles from './tournament-view.module.css';

const normalize = (text: string) => text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Participants par tête de série, avec une recherche par nom. */
export function ParticipantsView({ participants }: { participants: PublicParticipant[] }) {
  const [query, setQuery] = useState('');
  const inputId = useId();
  const needle = normalize(query.trim());
  const shown = needle
    ? participants.filter((item) => normalize(item.displayName).includes(needle))
    : participants;

  if (participants.length === 0) {
    return <p className={styles.empty}>Aucun participant pour le moment.</p>;
  }

  return (
    <div className={styles.participants}>
      <div className={styles.field}>
        <label htmlFor={inputId}>Rechercher un participant</label>
        <input
          id={inputId}
          type="search"
          className={styles.input}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          autoComplete="off"
        />
      </div>
      <p role="status" className={styles.muted}>
        {shown.length === participants.length
          ? `${participants.length} participants`
          : `${shown.length} sur ${participants.length} participants`}
      </p>
      {shown.length > 0 && (
        <ol className={styles.participantList}>
          {shown.map((participant) => (
            <li key={participant.id}>
              <span className={`${styles.seedBadge} tabular`}>
                {participant.seed === null ? (
                  <span aria-hidden="true">–</span>
                ) : (
                  <>
                    <span className={styles.srOnly}>Tête de série </span>
                    {participant.seed}
                  </>
                )}
              </span>
              <span className={styles.participantName}>{participant.displayName}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
