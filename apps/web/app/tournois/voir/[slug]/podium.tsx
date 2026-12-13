import type { PublicMatch, PublicParticipant, StageFormat } from '@epickem/shared';

import { ordinal, podium } from './bracket-model';
import styles from './tournament-view.module.css';

/** Podium d'une phase terminée : le moment que tout le monde attend, en tête de page. */
export function Podium({
  format,
  matches,
  participants,
}: {
  format: StageFormat;
  matches: PublicMatch[];
  participants: ReadonlyMap<string, PublicParticipant>;
}) {
  const places = podium(format, matches);
  if (places.length === 0) return null;
  return (
    <ol className={styles.podium} aria-label="Podium">
      {places.map(({ place, participantId }) => (
        <li key={participantId} data-place={place}>
          <span className={styles.podiumPlace}>{ordinal(place)}</span>
          <span className={styles.podiumName}>
            {participants.get(participantId)?.displayName ?? 'Inconnu'}
          </span>
        </li>
      ))}
    </ol>
  );
}
