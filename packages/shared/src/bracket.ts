import { z } from 'zod';

import type { BracketSide, MatchStatus } from './connector';
import type { StageFormat, StageStatus, TieBreaker } from './stages';

// Déroulé public d'un tournoi : phases, matchs, participants et planning (#22). Mêmes données
// pour un tournoi interne et un tournoi importé.

/** Phase telle que la page publique la présente. */
export interface PublicStage {
  id: string;
  /** Position dans le tournoi, à partir de 1. */
  order: number;
  name: string;
  format: StageFormat;
  status: StageStatus;
  matchCount: number;
  /** Matchs joués et à jouer, sans ceux contre un exempt : l'avancement de la phase. */
  progress: { played: number; total: number };
  /** Barème et départage du classement d'une phase en table (poules, suisse) ; null sinon. */
  table: { points: { win: number; draw: number; loss: number }; tieBreaker: TieBreaker } | null;
  /** Poules de la phase, dans l'ordre ; vide si elle n'en a pas. */
  groups: string[];
}

export interface PublicParticipant {
  id: string;
  displayName: string;
  seed: number | null;
}

export interface PublicMatchSlot {
  /** null tant que le qualifié n'est pas connu. */
  participantId: string | null;
  isBye: boolean;
  /** Manches gagnées ; négatif pour un forfait (DQ). En FFA : kills de la partie. */
  score: number | null;
  isWinner: boolean | null;
  /** FFA : place dans la partie, et points qu'elle rapporte (place et kills). */
  placement: number | null;
  points: number | null;
}

export interface PublicMatch {
  id: string;
  round: number;
  position: number;
  bracketSide: BracketSide | null;
  groupLabel: string | null;
  bestOf: number;
  status: MatchStatus;
  /** Dates ISO 8601 (UTC). */
  scheduledAt: string | null;
  startedAt: string | null;
  completedAt: string | null;
  slots: PublicMatchSlot[];
  winnerNextMatchId: string | null;
  loserNextMatchId: string | null;
}

/** `GET /tournaments/:slug/stages/:order/matches` : les matchs et ceux qui les jouent. */
export interface StageMatches {
  matches: PublicMatch[];
  /** Participants cités dans `matches`. */
  participants: PublicParticipant[];
}

/** Paramètres de `GET /tournaments/:slug/stages/:order/matches`. */
export const stageMatchesQuerySchema = z.object({
  /** Une seule poule de la phase : une phase de qualification en compte parfois des dizaines. */
  group: z.string().trim().min(1).max(20).optional(),
});
export type StageMatchesQuery = z.infer<typeof stageMatchesQuerySchema>;

/**
 * Résultat d'un duel saisi par l'organisateur (#17) : manches gagnées par la place 1 puis la
 * place 2. Le vainqueur est celui qui atteint la majorité du format (2 en BO3…).
 */
export const matchResultSchema = z.object({
  scores: z.tuple([
    z.int('Nombre de manches entier.').min(0, 'Au moins 0.').max(4, 'Au plus 4.'),
    z.int('Nombre de manches entier.').min(0, 'Au moins 0.').max(4, 'Au plus 4.'),
  ]),
});
export type MatchResultInput = z.infer<typeof matchResultSchema>;

/** Classement d'une partie FFA (#30) : chaque participant du lobby, sa place et ses kills. */
export const matchRankingSchema = z.object({
  ranking: z
    .array(
      z.object({
        participantId: z.uuid(),
        placement: z.int('Place entière.').min(1, 'Au moins 1.').max(200, 'Au plus 200.'),
        kills: z.int('Nombre entier.').min(0, 'Au moins 0.').max(999, 'Au plus 999.').default(0),
      }),
    )
    .min(2, 'Au moins 2 participants.')
    .max(200, 'Au plus 200 participants.'),
});
export type MatchRankingInput = z.infer<typeof matchRankingSchema>;

/** Manches à gagner pour remporter un match : 2 en BO3, 3 en BO5… */
export const winsNeeded = (bestOf: number) => Math.ceil(bestOf / 2);

/**
 * Barème et départage d'une phase en table (poules, suisse), d'après ses réglages ; ceux qui
 * manquent (tournoi importé) prennent les valeurs par défaut du format. null pour un arbre.
 */
export function tableRules(format: StageFormat, settings: unknown): PublicStage['table'] {
  if (format !== 'ROUND_ROBIN' && format !== 'SWISS') return null;
  const value = (settings ?? {}) as Partial<
    Record<'pointsWin' | 'pointsDraw' | 'pointsLoss', number> & { tieBreaker: TieBreaker }
  >;
  return {
    points: {
      win: value.pointsWin ?? 3,
      draw: value.pointsDraw ?? 1,
      loss: value.pointsLoss ?? 0,
    },
    tieBreaker: value.tieBreaker ?? (format === 'SWISS' ? 'BUCHHOLZ' : 'HEAD_TO_HEAD'),
  };
}

/** Match du planning, avec sa phase. */
export interface ScheduledMatch extends PublicMatch {
  stage: { order: number; name: string; format: StageFormat };
}

/** `GET /tournaments/:slug/schedule`. */
export interface TournamentSchedule {
  live: ScheduledMatch[];
  /** Prochains matchs, dans l'ordre prévu. */
  upcoming: ScheduledMatch[];
  /** Derniers résultats, du plus récent au plus ancien. */
  recent: ScheduledMatch[];
  participants: PublicParticipant[];
}

/** Nombre de matchs du planning dans chaque liste. */
export const SCHEDULE_LIMIT = 12;

export const BRACKET_SIDE_LABELS: Record<BracketSide, string> = {
  WINNERS: 'Tableau gagnant',
  LOSERS: 'Tableau perdant',
  GRAND_FINAL: 'Grande finale',
};

/**
 * Nom d'un tour, d'après sa place dans son côté de l'arbre : `fromEnd` vaut 0 pour le dernier
 * tour, 1 pour l'avant-dernier… Les phases sans arbre (poules, suisse) ont des tours numérotés.
 * Avec `position`, le match 2 du dernier tour d'une élimination simple est la petite finale :
 * c'est là que le moteur la place.
 */
/** Groupe d'un match : « Lobby A » en FFA, « Poule A » sinon. */
export const groupName = (format: StageFormat, label: string) =>
  `${format === 'FREE_FOR_ALL' ? 'Lobby' : 'Poule'} ${label}`;

export function roundLabel(
  format: StageFormat,
  side: BracketSide | null,
  round: number,
  fromEnd: number,
  position?: number,
): string {
  if (format !== 'SINGLE_ELIMINATION' && format !== 'DOUBLE_ELIMINATION') {
    if (format === 'FREE_FOR_ALL') return `Partie ${round}`;
    return format === 'SWISS' ? `Ronde ${round}` : `Tour ${round}`;
  }
  if (format === 'SINGLE_ELIMINATION' && fromEnd === 0 && position === 2) return 'Petite finale';
  if (side === 'GRAND_FINAL') return round === 1 ? 'Grande finale' : 'Grande finale (revanche)';
  if (side === 'LOSERS') return fromEnd === 0 ? 'Finale perdants' : `Tour perdants ${round}`;
  if (side === 'WINNERS') {
    const names = ['Finale gagnants', 'Demi-finales gagnants', 'Quarts de finale gagnants'];
    return names[fromEnd] ?? `Tour gagnants ${round}`;
  }
  const names = ['Finale', 'Demi-finales', 'Quarts de finale', 'Huitièmes de finale'];
  return names[fromEnd] ?? `Tour ${round}`;
}
