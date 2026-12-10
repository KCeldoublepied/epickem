import type { PublicMatch, PublicParticipant } from '@epickem/shared';

import {
  type BracketSection,
  matchStatusText,
  matchSummary,
  scoreText,
  slotName,
} from './bracket-model';
import styles from './tournament-view.module.css';

interface MatchListProps {
  sections: BracketSection[];
  participants: ReadonlyMap<string, PublicParticipant>;
  followed: string | null;
}

/**
 * Vue alternative de l'arbre : un tableau par tour, lisible ligne à ligne au clavier et au
 * lecteur d'écran. Elle porte exactement les mêmes informations que la vue graphique.
 */
export function MatchList({ sections, participants, followed }: MatchListProps) {
  return (
    <div className={styles.sections}>
      {sections.map((section) => (
        <section key={section.key} aria-labelledby={`liste-${section.key}`}>
          <h3
            id={`liste-${section.key}`}
            className={section.title ? styles.sectionTitle : styles.srOnly}
          >
            {section.title ?? 'Matchs'}
          </h3>
          {section.rounds.map((round) => (
            <div key={round.key} className={styles.tableWrap}>
              <table className={`${styles.table} ${styles.matchTable}`}>
                {/* Le nom du tour dit déjà son côté : « Finale gagnants », « Tour perdants 2 ». */}
                <caption className={styles.caption}>{round.label}</caption>
                <thead>
                  {round.matches.some((match) => match.slots.length > 2) ? (
                    <tr>
                      <th scope="col">Lobby</th>
                      <th scope="col" colSpan={3}>
                        Classement
                      </th>
                      <th scope="col">État</th>
                    </tr>
                  ) : (
                    <tr>
                      <th scope="col">N°</th>
                      <th scope="col">Participant 1</th>
                      <th scope="col">Score</th>
                      <th scope="col">Participant 2</th>
                      <th scope="col">État</th>
                    </tr>
                  )}
                </thead>
                <tbody>
                  {round.matches.map((match) => (
                    <MatchRow
                      key={match.id}
                      match={match}
                      participants={participants}
                      followed={followed}
                    />
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </section>
      ))}
    </div>
  );
}

function MatchRow({
  match,
  participants,
  followed,
}: {
  match: PublicMatch;
  participants: ReadonlyMap<string, PublicParticipant>;
  followed: string | null;
}) {
  const [a, b] = match.slots;
  const isFollowed =
    followed !== null && match.slots.some((slot) => slot.participantId === followed);
  const score =
    match.status === 'SCHEDULED' ? '–' : `${scoreText(a) || '–'} – ${scoreText(b) || '–'}`;
  // Partie FFA : tout le lobby sur une ligne, dans l'ordre d'arrivée une fois jouée.
  const lobby = match.slots.length > 2;

  return (
    <tr data-followed={isFollowed || undefined}>
      <td className="tabular">{lobby ? match.groupLabel : match.position}</td>
      {lobby ? (
        <td colSpan={3}>{matchSummary(match, participants)}</td>
      ) : (
        <>
          <ParticipantCell slot={a} participants={participants} followed={followed} />
          <td className={`${styles.scoreCell} tabular`}>{score}</td>
          <ParticipantCell slot={b} participants={participants} followed={followed} />
        </>
      )}
      <td>
        <span className={styles.matchStatus} data-status={match.status}>
          {match.status === 'LIVE' && <span className={styles.liveDot} aria-hidden="true" />}
          {matchStatusText(match)}
        </span>
        {match.bestOf > 1 && <span className={styles.muted}> · BO{match.bestOf}</span>}
      </td>
    </tr>
  );
}

function ParticipantCell({
  slot,
  participants,
  followed,
}: {
  slot: PublicMatch['slots'][number] | undefined;
  participants: ReadonlyMap<string, PublicParticipant>;
  followed: string | null;
}) {
  return (
    <td
      className={styles.participantCell}
      data-winner={slot?.isWinner === true || undefined}
      data-empty={!slot?.participantId || undefined}
    >
      {slotName(slot, participants)}
      {slot?.isWinner && <span className={styles.winnerTag}> ✓ vainqueur</span>}
      {followed !== null && slot?.participantId === followed && (
        <span className={styles.followTag}> ★ suivi</span>
      )}
    </td>
  );
}
