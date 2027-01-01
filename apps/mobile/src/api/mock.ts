import type {
  Page,
  PublicMatch,
  PublicParticipant,
  PublicStage,
  StageMatches,
  TournamentSchedule,
  TournamentSummary,
} from '@epickem/shared';

// Mode démo (EXPO_PUBLIC_API_URL=mock) : des tournois fictifs, sans serveur, pour développer
// les écrans et pour une démo hors réseau. Les dates sont calculées à partir de maintenant.

const HOUR = 3_600_000;
const at = (offsetHours: number) => new Date(Date.now() + offsetHours * HOUR).toISOString();

const team = (id: string, displayName: string, seed: number | null): PublicParticipant => ({
  id,
  displayName,
  seed,
});

/** Place d'un match : [participant, manches gagnées, vainqueur]. */
type Slot = [string | null, number | null, boolean | null];

function match(
  id: string,
  round: number,
  position: number,
  status: PublicMatch['status'],
  slots: Slot[],
  extra: Partial<PublicMatch> = {},
): PublicMatch {
  return {
    id,
    round,
    position,
    bracketSide: null,
    groupLabel: null,
    bestOf: 3,
    status,
    scheduledAt: null,
    startedAt: status === 'SCHEDULED' ? null : at(-1),
    completedAt: status === 'COMPLETED' ? at(-0.5) : null,
    slots: slots.map(([participantId, score, isWinner]) => ({
      participantId,
      isBye: false,
      score,
      isWinner,
    })),
    winnerNextMatchId: null,
    loserNextMatchId: null,
    ...extra,
  };
}

/** Avancement d'une phase : matchs terminés sur le total. */
const played = (matches: PublicMatch[]) => ({
  played: matches.filter((m) => m.status === 'COMPLETED').length,
  total: matches.length,
});

function summary(overrides: Partial<TournamentSummary>): TournamentSummary {
  return {
    id: 'demo',
    slug: 'demo',
    name: 'Démo',
    status: 'IN_PROGRESS',
    visibility: 'PUBLIC',
    startsAt: at(-3),
    locationType: 'ONSITE',
    location: 'Salle B204',
    participantType: 'TEAM',
    maxParticipants: 8,
    registrationMode: 'OPEN',
    registrationClosesAt: null,
    checkInOpensAt: null,
    customFields: [],
    game: { id: 'rl', slug: 'rocket-league', name: 'Rocket League' },
    organizer: { id: 'bde', username: 'bde', displayName: 'BDE Gaming' },
    source: null,
    participantCount: 8,
    ...overrides,
  };
}

interface DemoTournament {
  summary: TournamentSummary;
  participants: PublicParticipant[];
  stages: { stage: PublicStage; matches: PublicMatch[] }[];
}

/** Arbre à 8 équipes : quarts joués, une demie terminée, l'autre en direct, finale à venir. */
function cupOfWinter(): DemoTournament {
  const teams = [
    team('f1', 'Les Faucons', 1),
    team('f2', 'Nova Esport', 2),
    team('f3', 'Kraken Club', 3),
    team('f4', 'Team Atlas', 4),
    team('f5', 'Les Lynx', 5),
    team('f6', 'Orbital', 6),
    team('f7', 'Zénith', 7),
    team('f8', 'Phoenix', 8),
  ];
  const matches = [
    match('c-q1', 1, 1, 'COMPLETED', [
      ['f1', 2, true],
      ['f8', 0, false],
    ]),
    match('c-q2', 1, 2, 'COMPLETED', [
      ['f4', 1, false],
      ['f5', 2, true],
    ]),
    match('c-q3', 1, 3, 'COMPLETED', [
      ['f2', 2, true],
      ['f7', 1, false],
    ]),
    match('c-q4', 1, 4, 'COMPLETED', [
      ['f3', 2, true],
      ['f6', 0, false],
    ]),
    match('c-s1', 2, 1, 'COMPLETED', [
      ['f1', 2, true],
      ['f5', 1, false],
    ]),
    match('c-s2', 2, 2, 'LIVE', [
      ['f2', 1, null],
      ['f3', 1, null],
    ]),
    match(
      'c-f',
      3,
      1,
      'SCHEDULED',
      [
        ['f1', null, null],
        [null, null, null],
      ],
      {
        bestOf: 5,
        scheduledAt: at(1),
      },
    ),
  ];
  return {
    summary: summary({ id: 'cup', slug: 'coupe-d-hiver', name: "Coupe d'hiver" }),
    participants: teams,
    stages: [
      {
        stage: {
          id: 'cup-1',
          order: 1,
          name: 'Phase finale',
          format: 'SINGLE_ELIMINATION',
          status: 'IN_PROGRESS',
          matchCount: matches.length,
          progress: played(matches),
          groups: [],
        },
        matches,
      },
    ],
  };
}

/** Deux poules de 4 en round robin : deux tours joués, le troisième en cours. */
function thursdayLeague(): DemoTournament {
  const players = [
    ['l1', 'Mira'],
    ['l2', 'Sacha'],
    ['l3', 'Inès'],
    ['l4', 'Tom'],
    ['l5', 'Yanis'],
    ['l6', 'Léa'],
    ['l7', 'Hugo'],
    ['l8', 'Chloé'],
  ].map(([id, name]) => team(id, name, null));

  const group = (label: string, [a, b, c, d]: string[]): PublicMatch[] =>
    [
      match(`${label}1`, 1, 1, 'COMPLETED', [
        [a, 3, true],
        [d, 1, false],
      ]),
      match(`${label}2`, 1, 2, 'COMPLETED', [
        [b, 2, false],
        [c, 3, true],
      ]),
      match(`${label}3`, 2, 1, 'COMPLETED', [
        [a, 3, true],
        [c, 2, false],
      ]),
      match(`${label}4`, 2, 2, 'COMPLETED', [
        [d, 3, true],
        [b, 0, false],
      ]),
      match(`${label}5`, 3, 1, 'LIVE', [
        [a, 2, null],
        [b, 1, null],
      ]),
      match(
        `${label}6`,
        3,
        2,
        'SCHEDULED',
        [
          [c, null, null],
          [d, null, null],
        ],
        {
          scheduledAt: at(0.5),
        },
      ),
    ].map((m) => ({ ...m, groupLabel: label, bestOf: 5 }));

  const matches = [
    ...group('A', ['l1', 'l2', 'l3', 'l4']),
    ...group('B', ['l5', 'l6', 'l7', 'l8']),
  ];
  return {
    summary: summary({
      id: 'league',
      slug: 'ligue-du-jeudi',
      name: 'Ligue du jeudi',
      participantType: 'SOLO',
      locationType: 'ONLINE',
      location: null,
      game: { id: 'chess', slug: 'echecs', name: 'Échecs' },
    }),
    participants: players,
    stages: [
      {
        stage: {
          id: 'league-1',
          order: 1,
          name: 'Poules',
          format: 'ROUND_ROBIN',
          status: 'IN_PROGRESS',
          matchCount: matches.length,
          progress: played(matches),
          groups: ['A', 'B'],
        },
        matches,
      },
    ],
  };
}

/** Inscriptions ouvertes : des participants, pas encore de matchs. */
function springOpen(): DemoTournament {
  return {
    summary: summary({
      id: 'open',
      slug: 'open-de-printemps',
      name: 'Open de printemps',
      status: 'REGISTRATION',
      startsAt: at(24 * 30),
      maxParticipants: 16,
      participantCount: 5,
      game: { id: 'ssbu', slug: 'smash-ultimate', name: 'Super Smash Bros. Ultimate' },
    }),
    participants: ['Kenji', 'Alba', 'Rémi', 'Sofia', 'Malik'].map((name, i) =>
      team(`o${i + 1}`, name, null),
    ),
    stages: [],
  };
}

function schedule(tournament: DemoTournament): TournamentSchedule {
  const all = tournament.stages.flatMap(({ stage, matches }) =>
    matches.map((m) => ({ ...m, stage: { order: stage.order, name: stage.name } })),
  );
  return {
    live: all.filter((m) => m.status === 'LIVE'),
    upcoming: all.filter((m) => m.status === 'SCHEDULED'),
    recent: all.filter((m) => m.status === 'COMPLETED').reverse(),
    participants: tournament.participants,
  };
}

/**
 * Réponse fictive à un appel GET de l'API, au même format que la vraie ; null pour une route
 * inconnue (le client répond alors 404).
 */
export function mockResponse(path: string): unknown {
  const tournaments = [cupOfWinter(), thursdayLeague(), springOpen()];
  const [pathname] = path.split('?');
  const parts = pathname.split('/').filter(Boolean);
  if (parts[0] !== 'tournaments') return null;

  if (parts.length === 1) {
    return {
      items: tournaments.map((t) => t.summary),
      nextCursor: null,
    } satisfies Page<TournamentSummary>;
  }

  const tournament = tournaments.find((t) => t.summary.slug === decodeURIComponent(parts[1]));
  if (!tournament) return null;

  switch (parts[2]) {
    case undefined:
      return tournament.summary;
    case 'schedule':
      return schedule(tournament);
    case 'participants':
      return tournament.participants;
    case 'stages': {
      if (parts.length === 3) return tournament.stages.map(({ stage }) => stage);
      const stage = tournament.stages.find((s) => s.stage.order === Number(parts[3]));
      if (!stage || parts[4] !== 'matches') return null;
      return {
        matches: stage.matches,
        participants: tournament.participants,
      } satisfies StageMatches;
    }
    default:
      return null;
  }
}
