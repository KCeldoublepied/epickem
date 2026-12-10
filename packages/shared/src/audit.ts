// Journal d'audit (#26, ADR-0009) : qui a fait quoi, quand, sur un tournoi. Les entrées
// gardent un instantané lisible (noms, scores) : elles restent justes même si les données
// changent ensuite.

export const AUDIT_ACTIONS = [
  'tournament.published',
  'tournament.started',
  'tournament.synced',
  'registration.reviewed',
  'checkin.closed',
  'seeds.updated',
  'swiss.round_paired',
  'match.result_recorded',
  'match.result_corrected',
  'match.ranking_recorded',
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

/** Résultat d'un match tel qu'il est consigné. */
export interface AuditMatchResult {
  /** Tour du match : « Demi-finales », « Petite finale »… */
  round: string;
  players: [string, string];
  scores: [number, number];
}

/** Classement d'une partie FFA : noms dans l'ordre des places. */
export interface AuditMatchRanking {
  /** « Lobby A · Partie 2 ». */
  round: string;
  ranking: string[];
}

/** Instantanés de chaque action : `before` puis `after`. */
export interface AuditSnapshots {
  'tournament.published': { before: null; after: null };
  'tournament.started': { before: null; after: { participants: number } };
  'tournament.synced': { before: null; after: { source: string } };
  'registration.reviewed': { before: null; after: { name: string; status: string } };
  'checkin.closed': { before: null; after: { removed: string[]; promoted: string[] } };
  'seeds.updated': { before: { order: string[] }; after: { order: string[] } };
  'swiss.round_paired': { before: null; after: { round: number; bye: string | null } };
  'match.result_recorded': { before: null; after: AuditMatchResult };
  /** Classement FFA saisi (`before` null) ou corrigé. */
  'match.ranking_recorded': { before: AuditMatchRanking | null; after: AuditMatchRanking };
  'match.result_corrected': { before: AuditMatchResult; after: AuditMatchResult };
}

export type AuditEntry = {
  [A in AuditAction]: {
    id: string;
    action: A;
    /** null si le compte a été supprimé depuis. */
    actor: { displayName: string } | null;
    /** ISO 8601 (UTC). */
    createdAt: string;
  } & AuditSnapshots[A];
}[AuditAction];
