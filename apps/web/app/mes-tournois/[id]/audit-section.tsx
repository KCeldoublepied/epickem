'use client';

import { useState } from 'react';
import type { AuditEntry, AuditMatchResult, Page } from '@epickem/shared';

import { ApiRequestError, apiFetch, NETWORK_ERROR } from '../../api-client';
import formStyles from '../../tournois/tournament-form.module.css';
import { useApi } from '../../use-api';
import styles from './dashboard.module.css';

const PAGE_SIZE = 30;

const DATE_TIME = new Intl.DateTimeFormat('fr-FR', {
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

const result = ({ round, players, scores }: AuditMatchResult) =>
  `${round} : ${players[0]} ${scores[0]} – ${scores[1]} ${players[1]}`;

const REVIEW_LABELS: Record<string, string> = {
  ACCEPTED: 'acceptée',
  WAITLISTED: 'acceptée, en liste d’attente',
  REJECTED: 'refusée',
};

/** L'action en une phrase, avec ses instantanés : ce qui a changé, pas seulement quoi. */
export function describe(entry: AuditEntry): string {
  switch (entry.action) {
    case 'tournament.published':
      return 'Tournoi publié : les inscriptions sont ouvertes.';
    case 'tournament.started':
      return `Tournoi lancé avec ${entry.after.participants} participants.`;
    case 'tournament.synced':
      return 'Résultats synchronisés depuis la source.';
    case 'registration.reviewed':
      return `Inscription de ${entry.after.name} ${REVIEW_LABELS[entry.after.status] ?? entry.after.status}.`;
    case 'checkin.closed': {
      const { removed, promoted } = entry.after;
      const parts = [
        removed.length > 0 ? `absents retirés : ${removed.join(', ')}` : 'aucun absent',
        ...(promoted.length > 0 ? [`repêchés de la liste d’attente : ${promoted.join(', ')}`] : []),
      ];
      return `Check-in clos (${parts.join(' ; ')}).`;
    }
    case 'seeds.updated':
      return `Têtes de série : ${entry.after.order.join(', ')}.`;
    case 'swiss.round_paired':
      return `Ronde ${entry.after.round} tirée${entry.after.bye ? ` (${entry.after.bye} exempté)` : ''}.`;
    case 'match.result_recorded':
      return `Résultat saisi — ${result(entry.after)}.`;
    case 'match.result_corrected':
      return `Résultat corrigé — ${result(entry.before)}, devenu ${entry.after.scores[0]} – ${entry.after.scores[1]}.`;
    case 'match.ranking_recorded': {
      const ranking = (names: string[]) => names.map((name, index) => `${index + 1}. ${name}`);
      return entry.before
        ? `Classement corrigé — ${entry.after.round} : ${ranking(entry.after.ranking).join(', ')} (avant : ${entry.before.ranking.join(', ')}).`
        : `Classement saisi — ${entry.after.round} : ${ranking(entry.after.ranking).join(', ')}.`;
    }
  }
}

/**
 * Journal des actions sensibles du tournoi (#26) : qui, quoi, quand. En lecture seule, et
 * impossible à modifier, y compris en base.
 */
export function AuditSection({ tournamentId }: { tournamentId: string }) {
  const path = `/me/tournaments/${tournamentId}/audit?limit=${PAGE_SIZE}`;
  const first = useApi<Page<AuditEntry>>(path, 0);
  // Pages plus anciennes, chargées à la demande.
  const [older, setOlder] = useState<Page<AuditEntry> | null>(null);
  const [olderError, setOlderError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const entries = first.data ? [...first.data.items, ...(older?.items ?? [])] : null;
  const nextCursor = older ? older.nextCursor : (first.data?.nextCursor ?? null);
  const error = first.error ?? olderError;

  async function loadOlder(cursor: string) {
    setLoading(true);
    try {
      const page = await apiFetch<Page<AuditEntry>>(`${path}&cursor=${cursor}`);
      setOlder({ items: [...(older?.items ?? []), ...page.items], nextCursor: page.nextCursor });
      setOlderError(null);
    } catch (cause) {
      setOlderError(cause instanceof ApiRequestError ? cause.message : NETWORK_ERROR);
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className={styles.panel} aria-labelledby="journal-titre">
      <h2 id="journal-titre">Journal</h2>
      <p className={formStyles.hint}>
        Les actions sensibles du tournoi, de la plus récente à la plus ancienne. Ce journal ne se
        modifie pas : il fait foi en cas de contestation.
      </p>
      <div role="alert">{error && <p className={formStyles.fieldError}>{error}</p>}</div>
      {entries === null ? (
        !error && (
          <p className={formStyles.hint} role="status">
            Chargement du journal…
          </p>
        )
      ) : entries.length === 0 ? (
        <p>Rien pour l’instant : publication, lancement et résultats apparaîtront ici.</p>
      ) : (
        <ol className={styles.entries}>
          {entries.map((entry) => (
            <li key={entry.id} className={styles.auditEntry}>
              <p>{describe(entry)}</p>
              <p className={styles.auditMeta}>
                <time dateTime={entry.createdAt}>
                  {DATE_TIME.format(new Date(entry.createdAt))}
                </time>
                {' · '}
                {entry.actor?.displayName ?? 'Compte supprimé'}
              </p>
            </li>
          ))}
        </ol>
      )}
      {nextCursor && (
        <div>
          <button
            type="button"
            className={formStyles.secondary}
            disabled={loading}
            onClick={() => void loadOlder(nextCursor)}
          >
            {loading ? 'Chargement…' : 'Plus ancien'}
          </button>
        </div>
      )}
    </section>
  );
}
