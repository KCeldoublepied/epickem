import { z } from 'zod';

import type { PublicParticipant, ScheduledMatch } from './bracket';
import type { MatchStatus } from './connector';

// Pronostics match par match (#18) : le vainqueur, et en option le score exact.

/**
 * Corps de `PUT /matches/:matchId/prediction`. Le vainqueur gagne toujours le nombre de manches
 * que le format exige (2 en BO3) : le score exact se résume aux manches du perdant.
 */
export const predictionInputSchema = z.object({
  winnerId: z.uuid('Choisissez le vainqueur.'),
  /** Manches gagnées par le perdant : 1 pour un 2-1 en BO3. null : pas de score exact. */
  loserScore: z
    .int('Nombre de manches entier.')
    .min(0, 'Au moins 0.')
    .max(10, 'Au plus 10.')
    .nullable()
    .default(null),
});
export type PredictionInput = z.infer<typeof predictionInputSchema>;

export const RESOLUTION_STATUSES = ['PENDING', 'CORRECT', 'PARTIAL', 'WRONG', 'VOID'] as const;
export type ResolutionStatus = (typeof RESOLUTION_STATUSES)[number];

/** Pronostic du compte connecté sur un match. */
export interface MyPrediction {
  winnerId: string;
  loserScore: number | null;
  /** Bon vainqueur et bon score (ou sans score) : CORRECT ; bon vainqueur seul : PARTIAL. */
  status: ResolutionStatus;
  /** Points accordés par le barème, une fois le match joué. */
  points: number | null;
}

/** État des pronostics d'un match : sa fermeture, la répartition du public, le mien. */
export interface MatchPredictions {
  matchId: string;
  /** Plus aucun pronostic accepté : match lancé, joué, annulé, ou heure de fermeture passée. */
  locked: boolean;
  /** Heure de fermeture prévue, s'il y en a une (ISO 8601). Sinon, au lancement du match. */
  locksAt: string | null;
  /** Nombre de pronostics, et nombre par vainqueur choisi (identifiant du participant). */
  crowd: { total: number; picks: Record<string, number> };
  /** null sans connexion ou sans pronostic. */
  mine: MyPrediction | null;
}

/** Match pronostiquable, avec de quoi l'afficher seul : participants, phase, nom du tour. */
export interface PredictableMatch extends MatchPredictions {
  match: ScheduledMatch;
  /** « Demi-finales », « Poule A · Tour 2 »… */
  label: string;
}

/** `GET /tournaments/:slug/predictions`. */
export interface TournamentPredictions {
  /** Heure du serveur : la fermeture se compte sur son horloge, pas sur celle du navigateur. */
  serverTime: string;
  /** Le compte connecté organise ce tournoi : il en saisit les résultats, il ne pronostique pas. */
  isOrganizer: boolean;
  /** Matchs dont les participants sont connus, dans l'ordre du tournoi : phase, tour, position. */
  matches: PredictableMatch[];
  participants: PublicParticipant[];
}

/** Pronostic d'un autre spectateur, visible une fois le match verrouillé. */
export interface CrowdPrediction {
  username: string;
  displayName: string;
  winnerId: string;
  loserScore: number | null;
  status: ResolutionStatus;
}

/** `GET /tournaments/:slug/matches/:matchId/predictions`. */
export interface MatchCrowdPredictions {
  total: number;
  /** Les premiers, par ordre alphabétique des noms. */
  entries: CrowdPrediction[];
}

/**
 * Règle de fermeture, la même pour l'API et l'affichage : un match qui n'est plus programmé
 * (lancé, joué, annulé) est fermé, ainsi qu'un match dont l'heure de fermeture est passée.
 * Sans heure de fermeture explicite, c'est l'heure prévue du match qui compte.
 */
export function isPredictionLocked(
  match: {
    status: MatchStatus;
    predictionsLockAt: string | Date | null;
    scheduledAt: string | Date | null;
  },
  now: Date,
): boolean {
  if (match.status !== 'SCHEDULED') return true;
  const lockAt = match.predictionsLockAt ?? match.scheduledAt;
  return lockAt !== null && new Date(lockAt).getTime() <= now.getTime();
}

/** Heure de fermeture prévue d'un match, ou null s'il ferme à son lancement. */
export const predictionLockAt = (match: {
  predictionsLockAt: string | Date | null;
  scheduledAt: string | Date | null;
}): string | null => {
  const lockAt = match.predictionsLockAt ?? match.scheduledAt;
  return lockAt === null ? null : new Date(lockAt).toISOString();
};
