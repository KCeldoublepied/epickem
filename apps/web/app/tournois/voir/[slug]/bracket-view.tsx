'use client';

import { useLayoutEffect, useRef, useState } from 'react';
import type { PublicMatch, PublicParticipant } from '@epickem/shared';

import {
  type BracketSection,
  matchStatusText,
  matchSummary,
  scoreText,
  slotName,
} from './bracket-model';
import styles from './tournament-view.module.css';

interface BracketViewProps {
  sections: BracketSection[];
  participants: ReadonlyMap<string, PublicParticipant>;
  /** Participant suivi : ses matchs et son parcours sont mis en avant. */
  followed: string | null;
}

/** Arbre graphique : une colonne par tour, des traits vers le match suivant du vainqueur. */
export function BracketView({ sections, participants, followed }: BracketViewProps) {
  return (
    <div className={styles.sections}>
      {sections.map((section) => (
        <section key={section.key} aria-labelledby={`arbre-${section.key}`}>
          <h3
            id={`arbre-${section.key}`}
            className={section.title ? styles.sectionTitle : styles.srOnly}
          >
            {section.title ?? 'Arbre'}
          </h3>
          <BracketSectionView section={section} participants={participants} followed={followed} />
        </section>
      ))}
    </div>
  );
}

function BracketSectionView({
  section,
  participants,
  followed,
}: {
  section: BracketSection;
  participants: ReadonlyMap<string, PublicParticipant>;
  followed: string | null;
}) {
  const content = useRef<HTMLDivElement>(null);
  const lines = useConnectors(content, section, followed);
  const label = section.title ? `Arbre : ${section.title}` : 'Arbre';

  return (
    // Zone défilante atteignable au clavier : les flèches la font défiler (WCAG 2.1.1, règle
    // axe « scrollable-region-focusable »). Les cartes de match ne sont pas focalisables.
    // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
    <div className={styles.scroller} role="region" aria-label={label} tabIndex={0}>
      <div className={styles.bracket} ref={content}>
        <svg className={styles.lines} aria-hidden="true" focusable="false">
          {lines.map((line) => (
            <path key={line.key} d={line.d} data-followed={line.followed || undefined} />
          ))}
        </svg>
        {section.rounds.map((round) => (
          <div key={round.key} className={styles.round}>
            <h4 className={styles.roundTitle}>{round.label}</h4>
            <ol className={styles.roundMatches}>
              {round.matches.map((match) => (
                <li key={match.id} className={styles.matchCell}>
                  <MatchCard match={match} participants={participants} followed={followed} />
                </li>
              ))}
            </ol>
          </div>
        ))}
      </div>
    </div>
  );
}

const involves = (match: PublicMatch, participantId: string | null) =>
  participantId !== null && match.slots.some((slot) => slot.participantId === participantId);

function MatchCard({
  match,
  participants,
  followed,
}: {
  match: PublicMatch;
  participants: ReadonlyMap<string, PublicParticipant>;
  followed: string | null;
}) {
  const isFollowed = involves(match, followed);
  return (
    <article
      className={styles.match}
      data-match={match.id}
      data-status={match.status}
      data-followed={isFollowed || undefined}
      data-dimmed={(followed !== null && !isFollowed) || undefined}
    >
      {/* Le visuel ci-dessous est résumé en une phrase pour les lecteurs d'écran. */}
      <p className={styles.srOnly}>{matchSummary(match, participants)}</p>
      <p className={styles.matchMeta} aria-hidden="true">
        <span className={styles.matchStatus} data-status={match.status}>
          {match.status === 'LIVE' && <span className={styles.liveDot} aria-hidden="true" />}
          {matchStatusText(match)}
        </span>
        {match.bestOf > 1 && <span>BO{match.bestOf}</span>}
      </p>
      <ul className={styles.slots} aria-hidden="true">
        {match.slots.map((slot, index) => {
          const participant = slot.participantId ? participants.get(slot.participantId) : null;
          return (
            <li
              key={index}
              className={styles.slot}
              data-winner={slot.isWinner === true || undefined}
              data-loser={slot.isWinner === false || undefined}
              data-empty={!participant || undefined}
              data-followed={(followed !== null && slot.participantId === followed) || undefined}
            >
              <span className={`${styles.seed} tabular`}>{participant?.seed ?? ''}</span>
              <span className={styles.slotName}>{slotName(slot, participants)}</span>
              {slot.isWinner && (
                <span className={styles.winnerMark} title="Vainqueur">
                  ✓
                </span>
              )}
              <span className={`${styles.score} tabular`}>{scoreText(slot)}</span>
            </li>
          );
        })}
      </ul>
    </article>
  );
}

interface Line {
  key: string;
  d: string;
  followed: boolean;
}

/**
 * Traits entre chaque match et celui où va son vainqueur, tracés d'après la position réelle des
 * cartes : ils suivent la mise en page quelle que soit la forme de l'arbre (exempts, perdants…).
 */
function useConnectors(
  content: React.RefObject<HTMLDivElement | null>,
  section: BracketSection,
  followed: string | null,
): Line[] {
  const [lines, setLines] = useState<Line[]>([]);

  useLayoutEffect(() => {
    const root = content.current;
    if (!root) return;
    const matches = section.rounds.flatMap((round) => round.matches);

    const draw = () => {
      const origin = root.getBoundingClientRect();
      const boxes = new Map(
        [...root.querySelectorAll<HTMLElement>('[data-match]')].map((card) => [
          card.dataset['match'],
          card.getBoundingClientRect(),
        ]),
      );
      const next: Line[] = [];
      for (const match of matches) {
        const from = boxes.get(match.id);
        const to = boxes.get(match.winnerNextMatchId ?? '');
        // Seulement vers la droite : la grande finale rejouée reste dans la même colonne.
        if (!from || !to || to.left <= from.right) continue;
        const x1 = from.right - origin.left;
        const y1 = from.top + from.height / 2 - origin.top;
        const x2 = to.left - origin.left;
        const y2 = to.top + to.height / 2 - origin.top;
        const xm = Math.round((x1 + x2) / 2);
        const target = matches.find((item) => item.id === match.winnerNextMatchId);
        next.push({
          key: match.id,
          d: `M${x1} ${y1}H${xm}V${y2}H${x2}`,
          followed:
            followed !== null &&
            involves(match, followed) &&
            target !== undefined &&
            involves(target, followed),
        });
      }
      setLines(next);
    };

    draw();
    const observer = new ResizeObserver(draw);
    observer.observe(root);
    return () => observer.disconnect();
  }, [content, section, followed]);

  return lines;
}
