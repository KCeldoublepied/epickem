/**
 * FFA (#30) : les participants, répartis en lobbies, jouent plusieurs parties à plusieurs.
 * Chaque partie rapporte des points selon la place, plus des points par élimination (kill).
 */

import type { StageInput } from '@epickem/shared';

import { groupLabel } from './round-robin';
import { orderEntrants, type RandomSource } from './seeding';
import type { Entrant } from './types';

export type FreeForAllSettings = Extract<StageInput, { format: 'FREE_FOR_ALL' }>['settings'];

/** Partie d'un lobby : tous ses participants, sans suivant. */
export interface LobbyMatch {
  /** Lobby : "A", "B"… */
  lobby: string;
  /** Partie, à partir de 1. */
  round: number;
  /** Position du lobby. */
  position: number;
  slots: string[];
}

export interface FreeForAllState {
  lobbies: { label: string; entrantIds: string[] }[];
  matches: LobbyMatch[];
}

/**
 * Répartit les participants en lobbies d'au plus `lobbySize`, de tailles équilibrées, en
 * serpentin d'après le seeding (les meilleurs dans des lobbies différents), puis crée `rounds`
 * parties par lobby.
 */
export function generateFreeForAll(
  entrants: readonly Entrant[],
  settings: FreeForAllSettings,
  random: RandomSource = Math.random,
): FreeForAllState {
  if (settings.qualifiers !== undefined) {
    throw new RangeError(
      'Des lobbies qui qualifient pour une phase suivante ne sont pas encore gérés (#31).',
    );
  }
  const { seeding, lobbySize, rounds } = settings;
  if (seeding !== 'MANUAL' && seeding !== 'RANDOM') {
    throw new RangeError(`Le placement « ${seeding} » n'est pas encore géré (#31).`);
  }
  if (entrants.length < 2) throw new RangeError('Il faut au moins 2 participants.');

  const count = Math.ceil(entrants.length / lobbySize);
  const lobbies = Array.from({ length: count }, (_, index) => ({
    label: groupLabel(index),
    entrantIds: [] as string[],
  }));
  orderEntrants(entrants, seeding, random).forEach(({ id }, index) => {
    const lap = Math.floor(index / count);
    const column = index % count;
    lobbies[lap % 2 === 0 ? column : count - 1 - column]?.entrantIds.push(id);
  });

  const matches: LobbyMatch[] = [];
  for (let round = 1; round <= rounds; round++) {
    lobbies.forEach(({ label, entrantIds }, index) =>
      matches.push({ lobby: label, round, position: index + 1, slots: [...entrantIds] }),
    );
  }
  return { lobbies, matches };
}

/** Points d'une partie : barème de la place (0 au-delà), plus les kills. */
export function placementScore(
  placement: number,
  kills: number,
  { placementPoints, pointsPerKill }: Pick<FreeForAllSettings, 'placementPoints' | 'pointsPerKill'>,
): number {
  return (placementPoints[placement - 1] ?? 0) + kills * pointsPerKill;
}

export interface FfaSlot {
  participantId: string | null;
  placement?: number | null;
  /** Points de la partie, déjà calculés. */
  points?: number | null;
  /** Kills de la partie. */
  score: number | null;
}

export interface FfaStanding {
  participantId: string;
  /** Rang, partagé en cas d'égalité parfaite (points, victoires, kills). */
  rank: number;
  played: number;
  /** Parties terminées à la 1re place. */
  wins: number;
  kills: number;
  points: number;
}

/**
 * Classement d'une phase FFA : total des points, puis nombre de victoires, puis kills.
 * Les participants qui n'ont pas encore joué y figurent, à 0.
 */
export function ffaStandings(
  matches: readonly { status: string; slots: readonly FfaSlot[] }[],
): FfaStanding[] {
  const rows = new Map<string, FfaStanding>();
  for (const match of matches) {
    for (const slot of match.slots) {
      if (!slot.participantId) continue;
      const row = rows.get(slot.participantId) ?? {
        participantId: slot.participantId,
        rank: 0,
        played: 0,
        wins: 0,
        kills: 0,
        points: 0,
      };
      rows.set(slot.participantId, row);
      if (match.status !== 'COMPLETED' || !slot.placement) continue;
      row.played++;
      row.wins += slot.placement === 1 ? 1 : 0;
      row.kills += slot.score ?? 0;
      row.points += slot.points ?? 0;
    }
  }
  const key = (row: FfaStanding) => [row.points, row.wins, row.kills];
  const sorted = [...rows.values()].sort((a, b) => {
    const [x, y] = [key(a), key(b)];
    return y[0]! - x[0]! || y[1]! - x[1]! || y[2]! - x[2]!;
  });
  sorted.forEach((row, index) => {
    const previous = sorted[index - 1];
    row.rank =
      previous && key(previous).every((value, i) => value === key(row)[i])
        ? previous.rank
        : index + 1;
  });
  return sorted;
}
