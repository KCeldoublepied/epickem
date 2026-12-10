// Classements d'une phase, calculés à partir de ses matchs. Mêmes règles pour un tournoi
// interne et un tournoi importé : seuls comptent les liens entre matchs et les résultats.

export interface StandingSlot {
  participantId: string | null;
  score: number | null;
  isWinner: boolean | null;
  /** Place d'exempt : en ronde suisse, son adversaire gagne sans jouer. */
  isBye?: boolean;
}

export interface StandingMatch {
  id: string;
  status: 'SCHEDULED' | 'LIVE' | 'COMPLETED' | 'CANCELLED';
  winnerNextMatchId: string | null;
  loserNextMatchId: string | null;
  slots: readonly StandingSlot[];
}

export interface EliminationStanding {
  participantId: string;
  /**
   * Place finale, partagée par les éliminés d'un même tour. null pour qui n'est pas éliminé :
   * encore en lice, ou qualifié pour la phase suivante.
   */
  placement: number | null;
  wins: number;
  losses: number;
}

export interface TableStanding {
  participantId: string;
  /** Rang, partagé en cas d'égalité parfaite (points, différence, score marqué). */
  rank: number;
  played: number;
  wins: number;
  draws: number;
  losses: number;
  scoreFor: number;
  scoreAgainst: number;
  points: number;
}

export interface TablePoints {
  win: number;
  draw: number;
  loss: number;
}

interface Result {
  winner: StandingSlot & { participantId: string };
  loser: StandingSlot & { participantId: string };
}

/** Vainqueur et perdant d'un match terminé entre deux participants connus ; null sinon. */
function result(match: StandingMatch): Result | null {
  if (match.status !== 'COMPLETED') return null;
  const winner = match.slots.find((slot) => slot.isWinner === true && slot.participantId);
  const loser = match.slots.find((slot) => slot.isWinner === false && slot.participantId);
  return winner && loser ? ({ winner, loser } as Result) : null;
}

const participantsOf = (matches: readonly StandingMatch[]) => [
  ...new Set(matches.flatMap((match) => match.slots.flatMap((slot) => slot.participantId ?? []))),
];

/**
 * Classement d'un arbre à élimination (simple ou double). Un participant est éliminé par une
 * défaite qui ne l'envoie dans aucun autre match ; plus cette défaite est proche de la fin de
 * l'arbre, meilleure est sa place. On retrouve les places habituelles : 1, 2, 3, 4, 5, 5, 7, 7…
 * en double élimination, 1, 2, 3, 3, 5, 5, 5, 5… en simple.
 */
export function eliminationStandings(
  matches: readonly StandingMatch[],
  /** Phase terminée : le seul participant non éliminé est alors le vainqueur. */
  completed: boolean,
): EliminationStanding[] {
  const byId = new Map(matches.map((match) => [match.id, match]));
  const distances = new Map<string, number>();
  // Nombre de matchs entre celui-ci et la fin de l'arbre, en suivant le vainqueur.
  const distance = (match: StandingMatch, seen = new Set<string>()): number => {
    const known = distances.get(match.id);
    if (known !== undefined) return known;
    const next = byId.get(match.winnerNextMatchId ?? '');
    const value = next && !seen.has(next.id) ? 1 + distance(next, seen.add(match.id)) : 0;
    distances.set(match.id, value);
    return value;
  };

  // Petite finale : un match sans suivant où l'on n'arrive qu'en perdant (demi-finales). Elle
  // départage deux participants éliminés au même tour : son vainqueur prend la meilleure place.
  const reachedByWinning = new Set(matches.flatMap((match) => match.winnerNextMatchId ?? []));
  const feederOf = (match: StandingMatch) =>
    byId.has(match.winnerNextMatchId ?? '') || reachedByWinning.has(match.id)
      ? undefined
      : matches.find((other) => other.loserNextMatchId === match.id);

  const wins = new Map<string, number>();
  const losses = new Map<string, number>();
  /** Fin de parcours : tour de l'élimination (0 = finale), puis rang dans une petite finale. */
  const finished = new Map<string, { at: number; tier: number }>();
  /** Qualifiés pour une petite finale pas encore jouée : leur place n'est pas connue. */
  const pending = new Map<string, { at: number; tier: number }>();
  const finish = (id: string, at: number, tier = 1) => {
    const current = finished.get(id);
    if (!current || at < current.at) finished.set(id, { at, tier });
  };

  for (const match of matches) {
    const feeder = feederOf(match);
    const outcome = result(match);
    if (feeder && !outcome) {
      for (const { participantId } of match.slots) {
        if (participantId) pending.set(participantId, { at: distance(feeder), tier: 0 });
      }
    }
    if (!outcome) continue;
    const { winner, loser } = outcome;
    wins.set(winner.participantId, (wins.get(winner.participantId) ?? 0) + 1);
    losses.set(loser.participantId, (losses.get(loser.participantId) ?? 0) + 1);
    if (feeder) {
      finish(winner.participantId, distance(feeder), 0);
      finish(loser.participantId, distance(feeder), 1);
    } else if (!byId.has(match.loserNextMatchId ?? '')) {
      finish(loser.participantId, distance(match));
    }
  }

  const participants = participantsOf(matches);
  const contenders = participants.filter((id) => !finished.has(id) && !pending.has(id));
  const ahead = (a: { at: number; tier: number }, b: { at: number; tier: number }) =>
    a.at < b.at || (a.at === b.at && a.tier < b.tier);
  const placement = (id: string): number | null => {
    const mine = finished.get(id);
    if (!mine) return pending.has(id) || !completed || contenders.length !== 1 ? null : 1;
    const others = [...finished.values(), ...pending.values()];
    return 1 + contenders.length + others.filter((other) => ahead(other, mine)).length;
  };

  return participants
    .map((participantId) => ({
      participantId,
      placement: placement(participantId),
      wins: wins.get(participantId) ?? 0,
      losses: losses.get(participantId) ?? 0,
    }))
    .sort(
      (a, b) => (a.placement ?? 0) - (b.placement ?? 0) || b.wins - a.wins || a.losses - b.losses,
    );
}

/**
 * Classement d'une poule ou d'une ronde suisse : points selon le résultat, puis différence de
 * score, puis score marqué. Un match terminé sans vainqueur compte comme un nul.
 */
export function tableStandings(
  matches: readonly StandingMatch[],
  points: TablePoints = { win: 3, draw: 1, loss: 0 },
  /**
   * Départage des égalités de points (#28, #29) :
   * - `SCORE_DIFFERENCE` : différence de manches, puis manches gagnées ;
   * - `HEAD_TO_HEAD` : d'abord les matchs entre les ex æquo (points, puis différence), puis
   *   comme ci-dessus ;
   * - `BUCHHOLZ` (ronde suisse) : d'abord la somme des points des adversaires rencontrés.
   */
  tieBreaker: 'SCORE_DIFFERENCE' | 'HEAD_TO_HEAD' | 'BUCHHOLZ' = 'SCORE_DIFFERENCE',
): TableStanding[] {
  const rows = new Map<string, Omit<TableStanding, 'rank'>>(
    participantsOf(matches).map((participantId) => [
      participantId,
      {
        participantId,
        played: 0,
        wins: 0,
        draws: 0,
        losses: 0,
        scoreFor: 0,
        scoreAgainst: 0,
        points: 0,
      },
    ]),
  );

  for (const match of matches) {
    const slots = match.slots.filter((slot) => slot.participantId);
    // Exempt de ronde suisse : une victoire, sans manche ni adversaire.
    const [lone] = slots;
    if (
      match.status === 'COMPLETED' &&
      slots.length === 1 &&
      lone?.isWinner &&
      match.slots.some((slot) => slot.isBye)
    ) {
      const row = rows.get(lone.participantId as string);
      if (row) {
        row.played++;
        row.wins++;
        row.points += points.win;
      }
      continue;
    }
    if (match.status !== 'COMPLETED' || slots.length !== 2) continue;
    const draw = !slots.some((slot) => slot.isWinner);
    slots.forEach((slot, index) => {
      const row = rows.get(slot.participantId as string);
      const other = slots[1 - index];
      if (!row || !other) return;
      row.played++;
      // Un forfait est noté -1 : il ne retire rien au score.
      row.scoreFor += Math.max(slot.score ?? 0, 0);
      row.scoreAgainst += Math.max(other.score ?? 0, 0);
      if (draw) {
        row.draws++;
        row.points += points.draw;
      } else if (slot.isWinner) {
        row.wins++;
        row.points += points.win;
      } else {
        row.losses++;
        row.points += points.loss;
      }
    });
  }

  const completed = matches.filter(
    (match) =>
      match.status === 'COMPLETED' && match.slots.filter((slot) => slot.participantId).length === 2,
  );
  const opponents = (id: string) =>
    completed.flatMap((match) =>
      match.slots.some((slot) => slot.participantId === id)
        ? match.slots.flatMap((slot) =>
            slot.participantId && slot.participantId !== id ? [slot.participantId] : [],
          )
        : [],
    );

  // Mini-classement entre ex æquo : seuls comptent les matchs qu'ils ont joués entre eux.
  const headToHead = new Map<string, readonly number[]>();
  if (tieBreaker === 'HEAD_TO_HEAD') {
    const byPoints = new Map<number, string[]>();
    for (const row of rows.values()) {
      byPoints.set(row.points, [...(byPoints.get(row.points) ?? []), row.participantId]);
    }
    for (const tied of byPoints.values()) {
      if (tied.length < 2) continue;
      const among = completed.filter((match) =>
        match.slots.every((slot) => slot.participantId && tied.includes(slot.participantId)),
      );
      for (const row of tableStandings(among, points)) {
        headToHead.set(row.participantId, [row.points, row.scoreFor - row.scoreAgainst]);
      }
    }
  }

  const key = (row: Omit<TableStanding, 'rank'>): number[] => {
    const difference = [row.scoreFor - row.scoreAgainst, row.scoreFor];
    if (tieBreaker === 'HEAD_TO_HEAD') {
      return [row.points, ...(headToHead.get(row.participantId) ?? [0, 0]), ...difference];
    }
    if (tieBreaker === 'BUCHHOLZ') {
      const buchholz = opponents(row.participantId).reduce(
        (sum, id) => sum + (rows.get(id)?.points ?? 0),
        0,
      );
      return [row.points, buchholz, ...difference];
    }
    return [row.points, ...difference];
  };
  const keys = new Map([...rows.values()].map((row) => [row.participantId, key(row)]));
  const keyOf = (row: Omit<TableStanding, 'rank'>) => keys.get(row.participantId) ?? [];
  const compare = (a: number[], b: number[]) =>
    b.reduce((order, value, i) => order || value - (a[i] ?? 0), 0);

  const sorted = [...rows.values()].sort((a, b) => compare(keyOf(a), keyOf(b)));
  return sorted.map((row, index) => {
    const first = sorted.findIndex((other) => compare(keyOf(other), keyOf(row)) === 0);
    return { ...row, rank: (first === -1 ? index : first) + 1 };
  });
}
