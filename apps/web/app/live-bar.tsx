'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';

import type { LiveStatus } from './live';
import styles from './tournois/voir/[slug]/tournament-view.module.css';

/** Délai minimal entre deux annonces : les nouveautés reçues entre-temps sont regroupées. */
const ANNOUNCE_EVERY_MS = 10_000;
/** Attente avant une annonce : les nouvelles d'un même rechargement arrivent ensemble. */
const GATHER_MS = 400;

/**
 * Annonces aux lecteurs d'écran (ADR-0005, 03-A) : la première presque tout de suite, les
 * suivantes regroupées toutes les 10 secondes pour ne pas noyer l'écoute. Désactivables
 * (WCAG 2.2.4). Un message `last` (fin du tournoi…) passe après les autres du même groupe.
 */
export function useAnnouncer() {
  const [current, setCurrent] = useState({ id: 0, text: '' });
  const [enabled, setEnabled] = useState(true);
  const queue = useRef<string[]>([]);
  const tail = useRef<string[]>([]);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastAt = useRef(0);

  const announce = useCallback(
    (messages: string[], { last = false } = {}) => {
      if (!enabled || messages.length === 0) return;
      (last ? tail : queue).current.push(...messages);
      if (timer.current !== null) return;
      timer.current = setTimeout(
        () => {
          timer.current = null;
          lastAt.current = Date.now();
          const text = [...queue.current.splice(0), ...tail.current.splice(0)].join(' ');
          setCurrent((previous) => ({ id: previous.id + 1, text }));
        },
        Math.max(GATHER_MS, lastAt.current + ANNOUNCE_EVERY_MS - Date.now()),
      );
    },
    [enabled],
  );

  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current);
    },
    [],
  );

  return { current, announce, enabled, setEnabled };
}

export type Announcer = ReturnType<typeof useAnnouncer>;

const STATUS_TEXT: Record<LiveStatus, string> = {
  connecting: 'Connexion au direct…',
  live: 'En direct',
  offline: 'Direct interrompu, reconnexion…',
};

/** État du direct, réglage des annonces et région où elles sont lues. */
export function LiveBar({ status, announcer }: { status: LiveStatus; announcer: Announcer }) {
  const id = useId();
  return (
    <div className={styles.liveBar}>
      <p className={styles.liveStatus} data-status={status}>
        {status === 'live' && <span className={styles.liveDot} aria-hidden="true" />}
        {STATUS_TEXT[status]}
      </p>
      <div className={styles.liveToggle}>
        <input
          id={id}
          type="checkbox"
          checked={announcer.enabled}
          onChange={(event) => announcer.setEnabled(event.target.checked)}
        />
        <label htmlFor={id}>Annoncer les nouveautés au lecteur d’écran</label>
      </div>
      {/* role="status" : lu poliment, sans interrompre. Une clé neuve fait relire un même texte. */}
      <div role="status" className={styles.srOnly}>
        {announcer.enabled && <p key={announcer.current.id}>{announcer.current.text}</p>}
      </div>
    </div>
  );
}
