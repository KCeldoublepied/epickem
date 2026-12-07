import { z } from 'zod';

import type { StageFormat, StageStatus } from './stages';
import type { LocationType, ParticipantType, TournamentStatus } from './tournament';

// Contrat des connecteurs vers les sources externes de tournois (ADR-0007). Le cœur de la
// plateforme ne connaît que ces types : aucune structure propre à start.gg n'en sort.

/** Tournoi d'une source externe, désigné sans ambiguïté. */
export interface ExternalTournamentRef {
  /** Identifiant du connecteur, ex. "startgg". */
  connector: string;
  /** Identifiant du tournoi chez la source. */
  externalId: string;
  /** Page publique du tournoi chez la source : c'est le lien affiché sur la plateforme. */
  url: string;
}

/** Résultat d'une recherche : de quoi choisir le tournoi à importer. */
export interface ExternalTournamentSummary extends ExternalTournamentRef {
  name: string;
  game: string | null;
  /** ISO 8601 (UTC). */
  startsAt: string | null;
  participantCount: number | null;
}

/** Données que la source fournit : le constructeur de Pick'em s'en sert pour filtrer (02-F). */
export interface ConnectorCapabilities {
  seeds: boolean;
  /** Détail des manches d'un match. */
  games: boolean;
  characters: boolean;
  maps: boolean;
}

export const MATCH_STATUSES = ['SCHEDULED', 'LIVE', 'COMPLETED', 'CANCELLED'] as const;
export type MatchStatus = (typeof MATCH_STATUSES)[number];

export const BRACKET_SIDES = ['WINNERS', 'LOSERS', 'GRAND_FINAL'] as const;
export type BracketSide = (typeof BRACKET_SIDES)[number];

export interface NormalizedParticipant {
  externalId: string;
  displayName: string;
  seed: number | null;
}

export interface NormalizedMatchSlot {
  /** null tant que le qualifié n'est pas connu. */
  participantExternalId: string | null;
  score: number | null;
  isWinner: boolean | null;
}

export interface NormalizedMatch {
  externalId: string;
  /** Tour dans la phase (et dans son côté de l'arbre), à partir de 1. */
  round: number;
  /** Position dans le tour, à partir de 1. */
  position: number;
  bracketSide: BracketSide | null;
  /** Poule, quand la phase en a plusieurs. */
  groupLabel: string | null;
  bestOf: number;
  status: MatchStatus;
  /** Dates ISO 8601 (UTC). */
  scheduledAt: string | null;
  startedAt: string | null;
  completedAt: string | null;
  /** Dans l'ordre d'affichage. */
  slots: NormalizedMatchSlot[];
  /** Match où va le vainqueur, et le perdant en double élimination. */
  winnerNextExternalId: string | null;
  loserNextExternalId: string | null;
}

export interface NormalizedStage {
  name: string;
  format: StageFormat;
  status: StageStatus;
  matches: NormalizedMatch[];
}

/** Tournoi d'une source externe, converti vers le modèle de la plateforme. */
export interface NormalizedTournament extends ExternalTournamentRef {
  name: string;
  /** Nom du jeu chez la source. */
  game: string | null;
  status: TournamentStatus;
  startsAt: string | null;
  endsAt: string | null;
  locationType: LocationType;
  location: string | null;
  participantType: ParticipantType;
  teamSizeMin: number | null;
  teamSizeMax: number | null;
  /** Dans l'ordre du tournoi. */
  stages: NormalizedStage[];
  participants: NormalizedParticipant[];
}

/**
 * Connecteur vers une source de tournois. En brancher une nouvelle, c'est implémenter cette
 * interface et l'enregistrer dans le module `connectors` de l'API.
 * `fetchUpdates` (ADR-0007) arrivera avec la synchronisation (#41).
 */
export interface TournamentConnector {
  readonly id: string;
  readonly capabilities: ConnectorCapabilities;
  search(query: string): Promise<ExternalTournamentSummary[]>;
  /** null si l'adresse n'est pas celle d'un tournoi de cette source. */
  resolveUrl(url: string): Promise<ExternalTournamentRef | null>;
  fetchTournament(ref: ExternalTournamentRef): Promise<NormalizedTournament>;
}

/** Corps de `POST /imports`. */
export const importTournamentSchema = z.object({
  url: z.url({ protocol: /^https?$/, error: 'Collez l’adresse du tournoi.' }).max(500),
});
export type ImportTournamentInput = z.infer<typeof importTournamentSchema>;

/** Paramètres de `GET /imports/search`. */
export const importSearchSchema = z.object({
  q: z.string().trim().min(2, 'Au moins 2 caractères.').max(100),
});
export type ImportSearchQuery = z.infer<typeof importSearchSchema>;
