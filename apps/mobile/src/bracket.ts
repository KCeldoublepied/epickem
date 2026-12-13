import {
  BRACKET_SIDE_LABELS,
  type BracketSide,
  type PublicMatch,
  type PublicMatchSlot,
  type PublicParticipant,
  roundLabel,
  type StageFormat,
} from '@epickem/shared';

import { formatStart } from './format';

// Mise en forme des matchs d'une phase pour l'écran du tournoi : sections, tours, libellés.
// Même découpage que la page publique du web (apps/web/app/tournois/voir/[slug]/bracket-model.ts),
// pour que le site et l'app disent exactement la même chose.

/** Un tour d'une section : « Demi-finales », « Ronde 2 »… */
export interface RoundGroup {
  key: string;
  label: string;
  matches: PublicMatch[];
}

/** Tableau gagnant, tableau perdant ou poule ; `title` vaut null s'il n'y a qu'une section. */
export interface MatchSection {
  key: string;
  title: string | null;
  rounds: RoundGroup[];
}

/** Section d'un match : sa poule, ou son côté de l'arbre (la grande finale suit les gagnants). */
function sectionOf(match: PublicMatch): string {
  if (match.groupLabel) return `GROUP-${match.groupLabel}`;
  return match.bracketSide === 'LOSERS' ? 'LOSERS' : 'WINNERS';
}

function sectionTitle(key: string, format: StageFormat, sectionCount: number): string | null {
  if (key.startsWith('GROUP-')) return `Poule ${key.slice('GROUP-'.length)}`;
  if (format === 'DOUBLE_ELIMINATION' && sectionCount > 1) {
    return BRACKET_SIDE_LABELS[key as BracketSide];
  }
  return null;
}

/**
 * Range les matchs d'une phase par section puis par tour, dans l'ordre de jeu. En élimination
 * double : tableau gagnant (et grande finale), puis tableau perdant. En poules : une section par
 * poule.
 */
export function matchSections(format: StageFormat, matches: PublicMatch[]): MatchSection[] {
  // Dernier tour de chaque côté de l'arbre, pour nommer les tours depuis la fin (finale, demies…).
  const lastRound = new Map<BracketSide | null, number>();
  for (const match of matches) {
    lastRound.set(match.bracketSide, Math.max(lastRound.get(match.bracketSide) ?? 0, match.round));
  }

  const sideOrder = (side: BracketSide | null) => (side === 'GRAND_FINAL' ? 1 : 0);
  const sorted = [...matches].sort(
    (a, b) =>
      sideOrder(a.bracketSide) - sideOrder(b.bracketSide) ||
      a.round - b.round ||
      a.position - b.position,
  );

  const sections = new Map<string, Map<string, RoundGroup>>();
  for (const match of sorted) {
    const sectionKey = sectionOf(match);
    const rounds = sections.get(sectionKey) ?? new Map<string, RoundGroup>();
    sections.set(sectionKey, rounds);
    const roundKey = `${match.bracketSide ?? ''}-${match.round}`;
    const fromEnd = (lastRound.get(match.bracketSide) ?? match.round) - match.round;
    const round = rounds.get(roundKey) ?? {
      key: roundKey,
      label: roundLabel(format, match.bracketSide, match.round, fromEnd),
      matches: [],
    };
    rounds.set(roundKey, round);
    round.matches.push(match);
  }

  const order = (key: string) => (key === 'WINNERS' ? '0' : key === 'LOSERS' ? '1' : `2${key}`);
  return [...sections.keys()]
    .sort((a, b) => order(a).localeCompare(order(b)))
    .map((key) => ({
      key,
      title: sectionTitle(key, format, sections.size),
      rounds: [...(sections.get(key)?.values() ?? [])],
    }));
}

/** Participants indexés par identifiant, pour retrouver les noms des places de match. */
export const participantMap = (participants: PublicParticipant[]) =>
  new Map(participants.map((participant) => [participant.id, participant]));

/** Nom d'un participant d'une place de match, ou de ce qui l'occupera. */
export function slotName(
  slot: PublicMatchSlot | undefined,
  participants: ReadonlyMap<string, PublicParticipant>,
): string {
  if (slot?.participantId) return participants.get(slot.participantId)?.displayName ?? 'Inconnu';
  return slot?.isBye ? 'Exempt' : 'À déterminer';
}

/** Score affiché : vide avant le match, « DQ » pour un forfait. */
export function scoreText(slot: PublicMatchSlot | undefined): string {
  if (slot?.score === null || slot?.score === undefined) return '';
  return slot.score < 0 ? 'DQ' : String(slot.score);
}

/** État d'un match en toutes lettres : jamais porté par la seule couleur. */
export function matchStatusText(match: PublicMatch): string {
  switch (match.status) {
    case 'LIVE':
      return 'En direct';
    case 'COMPLETED':
      return 'Terminé';
    case 'CANCELLED':
      return 'Annulé';
    case 'SCHEDULED':
      return match.scheduledAt ? formatStart(match.scheduledAt) : 'À venir';
  }
}

/** Phrase complète pour TalkBack : « Alpha bat Delta 2 à 0 », « Alpha contre Bravo, en direct ». */
export function matchSummary(
  match: PublicMatch,
  participants: ReadonlyMap<string, PublicParticipant>,
): string {
  const [a, b] = match.slots;
  const winner = match.slots.find((slot) => slot.isWinner);
  const loser = match.slots.find((slot) => slot.isWinner === false);
  if (match.status === 'COMPLETED' && winner && loser) {
    const scores =
      winner.score !== null && loser.score !== null
        ? ` ${scoreText(winner)} à ${scoreText(loser)}`
        : '';
    return `${slotName(winner, participants)} bat ${slotName(loser, participants)}${scores}`;
  }
  const names = `${slotName(a, participants)} contre ${slotName(b, participants)}`;
  const live = match.status === 'LIVE' ? scoreLine(a, b) : '';
  return `${names}, ${matchStatusText(match).toLowerCase()}${live}`;
}

/** « , 1 à 1 » pendant un match en direct dont le score est connu. */
function scoreLine(a: PublicMatchSlot | undefined, b: PublicMatchSlot | undefined): string {
  const [left, right] = [scoreText(a), scoreText(b)];
  return left && right ? `, ${left} à ${right}` : '';
}

/** Participants rangés par tête de série (les non classés à la fin), puis par nom. */
export function bySeedThenName(a: PublicParticipant, b: PublicParticipant): number {
  const seed = (p: PublicParticipant) => p.seed ?? Number.POSITIVE_INFINITY;
  return (
    seed(a) - seed(b) || a.displayName.localeCompare(b.displayName, 'fr', { sensitivity: 'base' })
  );
}
