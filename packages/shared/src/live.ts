import { z } from 'zod';

import type { PublicParticipant, ScheduledMatch, TournamentSchedule } from './bracket';

// Temps réel (#21, ADR-0005). Le socket ne transporte que des signaux : le client recharge
// ensuite les données par l'API REST, qui reste la seule source de vérité et applique les
// règles d'accès.

/** Noms des messages Socket.io, identiques côté API, web et mobile. */
export const LIVE_EVENTS = {
  /** Client → serveur : suivre un tournoi, désigné par son slug. Réponse : WatchTournamentAck. */
  watchTournament: 'tournament.watch',
  /** Client → serveur : suivre les classements généraux et de saison. */
  watchLeaderboards: 'leaderboards.watch',
  /** Serveur → client : résultats, arbre ou planning du tournoi modifiés. */
  bracketUpdated: 'bracket.updated',
  /** Serveur → client : classement des pronostiqueurs modifié. */
  leaderboardUpdated: 'leaderboard.updated',
} as const;

export const watchTournamentSchema = z.string().trim().min(1).max(200);

export type WatchTournamentAck = { tournamentId: string } | { error: string };

/** Charge utile de `bracket.updated` et `leaderboard.updated` dans la salle d'un tournoi. */
export interface TournamentLiveEvent {
  tournamentId: string;
}

/** Au-delà, les nouveautés sont résumées en un seul message, pour ne pas noyer l'écoute. */
const DETAILED_ANNOUNCEMENTS = 3;

function nameOf(participants: PublicParticipant[], id: string | null): string {
  return participants.find((participant) => participant.id === id)?.displayName ?? 'À déterminer';
}

/** Les deux camps d'un match, avec leur nom. */
function sides(match: ScheduledMatch, participants: PublicParticipant[]) {
  return [0, 1].map((index) => {
    const slot = match.slots[index];
    return {
      name: nameOf(participants, slot?.participantId ?? null),
      score: slot?.score ?? null,
      isWinner: slot?.isWinner === true,
    };
  }) as [Side, Side];
}

type Side = { name: string; score: number | null; isWinner: boolean };

const scoreOf = (first: Side, second: Side) =>
  first.score !== null && second.score !== null ? ` (${first.score} à ${second.score})` : '';

function describeResult(match: ScheduledMatch, participants: PublicParticipant[]): string {
  const [a, b] = sides(match, participants);
  if (!a.isWinner && !b.isWinner) return `${a.name} et ${b.name} : match nul${scoreOf(a, b)}.`;
  const [winner, loser] = a.isWinner ? [a, b] : [b, a];
  // Score négatif : forfait (DQ), comme sur la page publique.
  if ((winner.score ?? 0) < 0 || (loser.score ?? 0) < 0) {
    return `${winner.name} gagne par forfait contre ${loser.name}.`;
  }
  return `${winner.name} bat ${loser.name}${scoreOf(winner, loser)}.`;
}

function summarize(
  matches: ScheduledMatch[],
  describe: (match: ScheduledMatch) => string,
  plural: string,
): string[] {
  if (matches.length > DETAILED_ANNOUNCEMENTS) return [`${matches.length} ${plural}.`];
  return matches.map(describe);
}

/**
 * Annonces pour les lecteurs d'écran après le rechargement du planning : matchs qui viennent de
 * se terminer ou de commencer. Rien au premier chargement (`previous` null).
 */
export function scheduleAnnouncements(
  previous: TournamentSchedule | null,
  next: TournamentSchedule,
): string[] {
  if (!previous) return [];
  const known = (list: ScheduledMatch[]) => new Set(list.map(({ id }) => id));
  const finished = known(previous.recent);
  const started = known(previous.live);
  const { participants } = next;

  return [
    ...summarize(
      next.recent.filter(({ id }) => !finished.has(id)),
      (match) => `Résultat : ${describeResult(match, participants)}`,
      'nouveaux résultats',
    ),
    ...summarize(
      next.live.filter(({ id }) => !started.has(id)),
      (match) => {
        const [a, b] = sides(match, participants);
        return `En cours : ${a.name} contre ${b.name}.`;
      },
      'matchs commencent',
    ),
  ];
}
