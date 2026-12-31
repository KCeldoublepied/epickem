/**
 * Génération d'un arbre à double élimination : tableau gagnant, tableau perdant et grande
 * finale, reliés entre eux. Un participant n'est éliminé qu'à sa deuxième défaite : sa première
 * le fait descendre du tableau gagnant au tableau perdant.
 */

import type { BracketSide } from '@epickem/shared';

import { declareWinner, emptySlot, slotOf, supportedSeeding } from './bracket';
import { placeEntrants } from './placement';
import { orderEntrants, type RandomSource } from './seeding';
import type {
  BracketMatch,
  DoubleEliminationMatch,
  DoubleEliminationSettings,
  DoubleEliminationState,
  Entrant,
  SideMatchRef,
} from './types';

/**
 * D'où vient l'occupant d'une place : un participant du premier tour (null pour un exempt), ou
 * le vainqueur ou le perdant d'un autre match.
 */
type Source =
  { kind: 'entrant'; entrant: Entrant | null } | { kind: 'winner' | 'loser'; from: string };

/** Match de l'arbre complet, avant que les matchs sans adversaire possible soient retirés. */
interface DraftMatch extends SideMatchRef {
  key: string;
  bestOf: number;
  sources: [Source, Source];
}

const SIDES: readonly BracketSide[] = ['WINNERS', 'LOSERS', 'GRAND_FINAL'];

const keyOf = ({ side, round, position }: SideMatchRef) => `${side}.${round}.${position}`;

/** Arbre en construction : les matchs à jouer, et ce qui sort de chaque match. */
interface BracketDraft {
  matches: DraftMatch[];
  winners: Map<string, Source | null>;
  losers: Map<string, Source | null>;
}

/**
 * Génère l'arbre d'une phase à double élimination, quel que soit le nombre de participants.
 *
 * Tableau gagnant : le même arbre qu'en élimination simple (voir `generateSingleElimination`),
 * exempts compris. Le perdant de chacun de ses matchs descend dans le tableau perdant.
 *
 * Tableau perdant, pour un tableau gagnant de k tours : 2 (k - 1) tours, qui alternent.
 * - Tour 1 : les perdants du tour 1 du tableau gagnant s'affrontent deux à deux.
 * - Tours pairs (2r) : les qualifiés du tour précédent reçoivent les perdants du tour r + 1 du
 *   tableau gagnant, en place 1. Ces perdants arrivent dans l'ordre inverse un tour sur deux,
 *   pour éviter de rejouer aussitôt un match du tableau gagnant.
 * - Tours impairs suivants : les qualifiés du tour précédent s'affrontent deux à deux.
 * Le dernier tour, la finale perdants, oppose le perdant de la finale gagnants au meilleur du
 * tableau perdant.
 *
 * Grande finale : le vainqueur du tableau gagnant (place 1) contre celui du tableau perdant
 * (place 2). Avec `grandFinalReset`, un second match est prévu au tour 2 : il ne se joue que
 * si le vainqueur du tableau perdant gagne le premier (voir `needsGrandFinalReset`). À deux
 * participants, il n'y a pas de tableau perdant : le perdant du premier match va directement en
 * grande finale.
 *
 * Exempts : un match du premier tour face à un exempt n'a pas de perdant. Un match du tableau
 * perdant qui ne peut recevoir qu'un participant, ou aucun, n'est donc pas créé : ce
 * participant passe directement au match suivant. Les tours et les positions sont ensuite
 * renumérotés pour rester consécutifs. Le tableau perdant compte ainsi exactement n - 2 matchs
 * pour n participants, tous à jouer.
 *
 * `random` ne sert qu'au tirage au sort (`seeding: 'RANDOM'`).
 */
export function generateDoubleElimination(
  entrants: readonly Entrant[],
  settings: DoubleEliminationSettings,
  random: RandomSource = Math.random,
): DoubleEliminationState {
  const seeding = supportedSeeding(settings, 'double élimination');
  const places = placeEntrants(orderEntrants(entrants, seeding, random));
  const size = places.length;
  const winnersRounds = Math.log2(size);

  const draft: BracketDraft = { matches: [], winners: new Map(), losers: new Map() };
  buildWinnersBracket(draft, places, settings.bestOf);
  buildLosersBracket(draft, size, settings.bestOf);
  buildGrandFinal(draft, winnersRounds, settings);

  const { refs, rounds } = renumber(draft.matches);
  const matches = linkMatches(draft.matches, refs);
  sortMatches(matches);
  qualifyAgainstByes(matches);

  return { size, rounds, matches };
}

/** Tableau gagnant : au tour 1 les participants, ensuite les vainqueurs du tour précédent. */
function buildWinnersBracket(
  draft: BracketDraft,
  places: readonly (Entrant | null)[],
  bestOf: number,
): void {
  const winnersRounds = Math.log2(places.length);

  for (let position = 1; position <= places.length / 2; position++) {
    const ref: SideMatchRef = { side: 'WINNERS', round: 1, position };
    const first = places[2 * position - 2] ?? null;
    const second = places[2 * position - 1] ?? null;
    addMatch(draft, ref, bestOf, [
      { kind: 'entrant', entrant: first },
      { kind: 'entrant', entrant: second },
    ]);
    // Face à un exempt, personne ne perd : personne ne descend dans le tableau perdant.
    const hasBye = first === null || second === null;
    if (hasBye) draft.losers.set(keyOf(ref), null);
  }

  for (let round = 2; round <= winnersRounds; round++) {
    const matchCount = places.length / 2 ** round;
    for (let position = 1; position <= matchCount; position++) {
      const previous = { side: 'WINNERS', round: round - 1 } as const;
      addMatch(draft, { side: 'WINNERS', round, position }, bestOf, [
        required(winnerOf(draft, { ...previous, position: 2 * position - 1 })),
        required(winnerOf(draft, { ...previous, position: 2 * position })),
      ]);
    }
  }
}

/** Tableau perdant : ne crée que les matchs qui auront deux participants. */
function buildLosersBracket(draft: BracketDraft, size: number, bestOf: number): void {
  const losersRounds = losersRoundCount(Math.log2(size));

  for (let round = 1; round <= losersRounds; round++) {
    const matchCount = size / 2 ** (Math.ceil(round / 2) + 1);
    for (let position = 1; position <= matchCount; position++) {
      const ref: SideMatchRef = { side: 'LOSERS', round, position };
      const [first, second] = losersMatchSources(draft, round, position, matchCount);
      if (first && second) {
        addMatch(draft, ref, bestOf, [first, second]);
      } else {
        // Un seul participant possible (ou aucun) : il passe au match suivant sans jouer.
        draft.winners.set(keyOf(ref), first ?? second);
      }
    }
  }
}

/** Qui s'affronte dans un match du tableau perdant (règles : `generateDoubleElimination`). */
function losersMatchSources(
  draft: BracketDraft,
  round: number,
  position: number,
  matchCount: number,
): [Source | null, Source | null] {
  // Tour 1 : les perdants du tour 1 du tableau gagnant, deux à deux.
  if (round === 1) {
    return [
      loserOf(draft, { side: 'WINNERS', round: 1, position: 2 * position - 1 }),
      loserOf(draft, { side: 'WINNERS', round: 1, position: 2 * position }),
    ];
  }

  const previous = { side: 'LOSERS', round: round - 1 } as const;

  // Tours pairs : un perdant qui descend du tableau gagnant contre un qualifié du tour précédent.
  if (round % 2 === 0) {
    const isReversed = (round / 2) % 2 === 1;
    const winnersPosition = isReversed ? matchCount + 1 - position : position;
    return [
      loserOf(draft, { side: 'WINNERS', round: round / 2 + 1, position: winnersPosition }),
      winnerOf(draft, { ...previous, position }),
    ];
  }

  // Tours impairs suivants : les qualifiés du tour précédent, deux à deux.
  return [
    winnerOf(draft, { ...previous, position: 2 * position - 1 }),
    winnerOf(draft, { ...previous, position: 2 * position }),
  ];
}

/** Grande finale, et son second match éventuel. */
function buildGrandFinal(
  draft: BracketDraft,
  winnersRounds: number,
  settings: DoubleEliminationSettings,
): void {
  const bestOf = settings.finalBestOf ?? settings.bestOf;
  const losersRounds = losersRoundCount(winnersRounds);
  const winnersFinal: SideMatchRef = { side: 'WINNERS', round: winnersRounds, position: 1 };
  const losersFinal: SideMatchRef = { side: 'LOSERS', round: losersRounds, position: 1 };
  const grandFinal: SideMatchRef = { side: 'GRAND_FINAL', round: 1, position: 1 };

  // À deux participants, pas de tableau perdant : le perdant du match va en grande finale.
  const losersChampion =
    losersRounds === 0 ? loserOf(draft, winnersFinal) : winnerOf(draft, losersFinal);

  addMatch(draft, grandFinal, bestOf, [
    required(winnerOf(draft, winnersFinal)),
    required(losersChampion),
  ]);
  if (settings.grandFinalReset) {
    addMatch(draft, { ...grandFinal, round: 2 }, bestOf, [
      required(winnerOf(draft, grandFinal)),
      required(loserOf(draft, grandFinal)),
    ]);
  }
}

/** Des tours et positions consécutifs, côté par côté, malgré les matchs non créés. */
function renumber(draftMatches: readonly DraftMatch[]) {
  const refs = new Map<string, SideMatchRef>();
  const rounds: Record<BracketSide, number> = { WINNERS: 0, LOSERS: 0, GRAND_FINAL: 0 };

  for (const side of SIDES) {
    const sideMatches = draftMatches.filter((match) => match.side === side);
    // Les matchs ont été ajoutés dans l'ordre des tours, puis des positions.
    const oldRounds = [...new Set(sideMatches.map((match) => match.round))];
    rounds[side] = oldRounds.length;

    oldRounds.forEach((oldRound, roundIndex) => {
      const roundMatches = sideMatches.filter((match) => match.round === oldRound);
      roundMatches.forEach((match, matchIndex) => {
        refs.set(match.key, { side, round: roundIndex + 1, position: matchIndex + 1 });
      });
    });
  }
  return { refs, rounds };
}

/** Crée les matchs définitifs, reliés entre eux, avec les participants du premier tour. */
function linkMatches(
  draftMatches: readonly DraftMatch[],
  refs: ReadonlyMap<string, SideMatchRef>,
): DoubleEliminationMatch[] {
  const matchByKey = new Map<string, DoubleEliminationMatch>();
  for (const { key, bestOf } of draftMatches) {
    matchByKey.set(key, {
      ...required(refs.get(key)),
      bestOf,
      slots: [emptySlot(), emptySlot()],
      winnerId: null,
      winnerNext: null,
      loserNext: null,
    });
  }

  for (const { key, sources } of draftMatches) {
    const match = required(matchByKey.get(key));
    sources.forEach((source, index) => {
      if (source.kind === 'entrant') {
        match.slots[index] = slotOf(source.entrant);
        return;
      }
      const previousMatch = required(matchByKey.get(source.from));
      const next = { ...required(refs.get(key)), slot: index === 0 ? 1 : 2 } as const;
      if (source.kind === 'winner') previousMatch.winnerNext = next;
      else previousMatch.loserNext = next;
    });
  }
  return [...matchByKey.values()];
}

function sortMatches(matches: DoubleEliminationMatch[]): void {
  matches.sort(
    (a, b) =>
      SIDES.indexOf(a.side) - SIDES.indexOf(b.side) || a.round - b.round || a.position - b.position,
  );
}

/** Face à un exempt, le participant passe d'office au tour 2 du tableau gagnant. */
function qualifyAgainstByes(matches: readonly DoubleEliminationMatch[]): void {
  for (const match of matches) {
    if (match.side !== 'WINNERS' || match.round !== 1) continue;
    const [first, second] = match.slots;
    if (first.isBye && second.entrantId) declareWinner(matches, match, second.entrantId);
    else if (second.isBye && first.entrantId) declareWinner(matches, match, first.entrantId);
  }
}

/** Ajoute un match à jouer : il aura un vainqueur et un perdant. */
function addMatch(
  draft: BracketDraft,
  ref: SideMatchRef,
  bestOf: number,
  sources: [Source, Source],
): void {
  const key = keyOf(ref);
  draft.matches.push({ ...ref, key, bestOf, sources });
  draft.winners.set(key, { kind: 'winner', from: key });
  draft.losers.set(key, { kind: 'loser', from: key });
}

const losersRoundCount = (winnersRounds: number) => 2 * (winnersRounds - 1);

/** Qui sort vainqueur d'un match, null si personne. */
const winnerOf = (draft: BracketDraft, ref: SideMatchRef) => outcomeOf(draft.winners, ref);
/** Qui sort perdant d'un match, null si personne. */
const loserOf = (draft: BracketDraft, ref: SideMatchRef) => outcomeOf(draft.losers, ref);

function outcomeOf(outcomes: BracketDraft['winners'], ref: SideMatchRef): Source | null {
  const source = outcomes.get(keyOf(ref));
  if (source === undefined) throw new RangeError(`Match non généré : ${keyOf(ref)}.`);
  return source;
}

/** Valeur qui existe toujours si l'arbre est bien construit. */
function required<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error('Arbre incohérent.');
  return value;
}

/**
 * Le second match de grande finale se joue-t-il ? Seulement si le vainqueur du tableau perdant
 * (place 2) gagne le premier : le vainqueur du tableau gagnant n'a alors perdu qu'une fois.
 * Sinon, ce second match est à annuler.
 */
export function needsGrandFinalReset(
  grandFinal: Pick<BracketMatch, 'slots'>,
  winnerId: string,
): boolean {
  return winnerId !== grandFinal.slots[0].entrantId;
}
