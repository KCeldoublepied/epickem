import { eliminationStandings, ffaStandings, tableStandings } from '@epickem/tournament-engine';
import {
  BRACKET_SIDE_LABELS,
  type BracketSide,
  type PublicMatch,
  type PublicMatchSlot,
  type PublicParticipant,
  type PublicStage,
  roundLabel,
  type StageFormat,
} from '@epickem/shared';

// Mise en forme d'une phase pour la page publique : sections de l'arbre, tours, libellés.
// Les vues graphique et liste partagent ce modèle : elles disent exactement la même chose.

export interface RoundColumn {
  key: string;
  label: string;
  matches: PublicMatch[];
}

export interface BracketSection {
  key: string;
  /** null quand la phase n'a qu'une section. */
  title: string | null;
  rounds: RoundColumn[];
}

const ELIMINATION: StageFormat[] = ['SINGLE_ELIMINATION', 'DOUBLE_ELIMINATION'];

export const isElimination = (format: StageFormat) => ELIMINATION.includes(format);

/** Tableau gagnant (suivi de la grande finale) puis tableau perdant ; une seule section sinon. */
export function bracketSections(format: StageFormat, matches: PublicMatch[]): BracketSection[] {
  const sectionOf = (side: BracketSide | null) => (side === 'LOSERS' ? 'LOSERS' : 'WINNERS');
  const lastRound = new Map<BracketSide | null, number>();
  for (const match of matches) {
    lastRound.set(match.bracketSide, Math.max(lastRound.get(match.bracketSide) ?? 0, match.round));
  }

  const sections = new Map<string, Map<string, RoundColumn>>();
  const sideOrder = (side: BracketSide | null) => (side === 'GRAND_FINAL' ? 1 : 0);
  const sorted = [...matches].sort(
    (a, b) =>
      sideOrder(a.bracketSide) - sideOrder(b.bracketSide) ||
      a.round - b.round ||
      a.position - b.position,
  );
  for (const match of sorted) {
    const section = sectionOf(match.bracketSide);
    const columns = sections.get(section) ?? new Map<string, RoundColumn>();
    sections.set(section, columns);
    const fromEnd = (lastRound.get(match.bracketSide) ?? match.round) - match.round;
    // La petite finale (même tour que la finale) a sa propre colonne.
    const label = roundLabel(format, match.bracketSide, match.round, fromEnd, match.position);
    const key =
      label === 'Petite finale' ? 'petite-finale' : `${match.bracketSide ?? ''}-${match.round}`;
    const column = columns.get(key) ?? { key, label, matches: [] };
    columns.set(key, column);
    column.matches.push(match);
  }

  const double = format === 'DOUBLE_ELIMINATION' && sections.size > 1;
  return ['WINNERS', 'LOSERS']
    .filter((key) => sections.has(key))
    .map((key) => ({
      key,
      title: double ? BRACKET_SIDE_LABELS[key as BracketSide] : null,
      rounds: [...(sections.get(key)?.values() ?? [])],
    }));
}

/** Trois premières places d'une phase terminée, partagées en cas d'égalité. */
export function podium(
  format: StageFormat,
  matches: PublicMatch[],
  /** Barème et départage d'une phase en table (`tableRules`). */
  table: PublicStage['table'] = null,
): { place: number; participantId: string }[] {
  const rows = isElimination(format)
    ? eliminationStandings(matches, true).map((row) => ({ ...row, place: row.placement }))
    : format === 'FREE_FOR_ALL'
      ? ffaStandings(matches).map((row) => ({ ...row, place: row.rank }))
      : tableStandings(matches, table?.points, table?.tieBreaker).map((row) => ({
          ...row,
          place: row.rank,
        }));
  return rows.flatMap(({ place, participantId }) =>
    place !== null && place <= 3 ? [{ place, participantId }] : [],
  );
}

/** Nom du tour de chaque match, comme dans l'arbre : « Demi-finales », « Petite finale »… */
export function roundLabelOf(
  format: StageFormat,
  matches: PublicMatch[],
): (match: PublicMatch) => string {
  const labels = new Map(
    bracketSections(format, matches).flatMap((section) =>
      section.rounds.flatMap((round) => round.matches.map((match) => [match.id, round.label])),
    ),
  );
  return (match) => labels.get(match.id) ?? '';
}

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

const DATE_TIME = new Intl.DateTimeFormat('fr-FR', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
});

export const formatDateTime = (iso: string) => DATE_TIME.format(new Date(iso));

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
      return match.scheduledAt ? formatDateTime(match.scheduledAt) : 'À venir';
  }
}

/** Phrase complète pour les lecteurs d'écran : « Alice bat Bob 3 à 1 », « Alice contre Bob ». */
export function matchSummary(
  match: PublicMatch,
  participants: ReadonlyMap<string, PublicParticipant>,
): string {
  // Partie FFA : le classement, ou la liste des participants avant la partie.
  if (match.slots.some((slot) => slot.placement !== null) || match.slots.length > 2) {
    if (match.status !== 'COMPLETED') {
      return `${match.slots.map((slot) => slotName(slot, participants)).join(', ')} : ${matchStatusText(match).toLowerCase()}`;
    }
    return [...match.slots]
      .sort((x, y) => (x.placement ?? Infinity) - (y.placement ?? Infinity))
      .map((slot) => `${ordinal(slot.placement ?? 0)} ${slotName(slot, participants)}`)
      .join(', ');
  }
  const [a, b] = match.slots;
  const [nameA, nameB] = [slotName(a, participants), slotName(b, participants)];
  const winner = match.slots.find((slot) => slot.isWinner);
  const loser = match.slots.find((slot) => slot.isWinner === false);
  if (match.status === 'COMPLETED' && winner && loser) {
    const scores =
      winner.score !== null && loser.score !== null
        ? ` ${scoreText(winner)} à ${scoreText(loser)}`
        : '';
    return `${slotName(winner, participants)} bat ${slotName(loser, participants)}${scores}`;
  }
  return `${nameA} contre ${nameB}, ${matchStatusText(match).toLowerCase()}`;
}

/** « 1er », « 2e », « 3e »… */
export const ordinal = (rank: number) => (rank === 1 ? '1er' : `${rank}e`);

export const byName = (a: PublicParticipant, b: PublicParticipant) =>
  a.displayName.localeCompare(b.displayName, 'fr', { sensitivity: 'base' });
