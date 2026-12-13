import { randomBytes } from 'node:crypto';
import type {
  NormalizedMatch,
  NormalizedTournament,
  ParticipantType,
  StageFormat,
  TournamentConnector,
} from '@epickem/shared';
import { hashPassword } from '../src/auth/password';
import { ImportService } from '../src/connectors/import.service';
import type { Prisma } from '../src/generated/prisma/client';
import type { LiveGateway } from '../src/live/live.gateway';
import { MatchesService } from '../src/matches/matches.service';
import { predictionOutcome } from '../src/matches/prediction-outcome';
import type { PrismaService } from '../src/prisma/prisma.service';
import { TournamentsService } from '../src/tournaments/tournaments.service';

/*
 * Données de démonstration (#54) : trois tournois internes (ronde suisse terminée, double
 * élimination en cours, FFA en cours) et deux tournois start.gg importés, avec des
 * pronostiqueurs dont les pronostics et Pick'em sont résolus.
 *
 * Tout est inventé (01-C) et tiré d'un aléa fixe : la démo est la même à chaque chargement.
 * Les tournois internes passent par les vrais services (lancement, saisie, rondes suisses), les
 * tournois importés par le vrai import. Relançable : un tournoi déjà présent est laissé tel quel.
 */

const DOMAIN = 'demo.epickem.test';
const DAY = 24 * 60 * 60 * 1000;
// shortcut: barème provisoire, en attendant le barème des pronostics (#19) qui calculera les points.
const POINTS = { CORRECT: 3, PARTIAL: 1, WRONG: 0 } as const;
const PICKEM_POINTS = 5;

const SPECTATORS = [
  'Lynx', 'Orage', 'Pixel', 'Nova', 'Kraken', 'Sirocco',
  'Mistral', 'Comète', 'Rubis', 'Zéphyr', 'Atlas', 'Luciole',
]; // prettier-ignore

/** Aléa reproductible (mulberry32). */
function seeded(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const random = seeded(54);
const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)] as T;

/** Un duel en BO3 : la meilleure tête de série gagne plus souvent, sans que ce soit joué d'avance. */
function play(seedA: number, seedB: number): { aWins: boolean; loserScore: number } {
  const favourite = Math.min(0.85, 0.5 + 0.06 * Math.abs(seedA - seedB));
  const aFavourite = seedA < seedB;
  return { aWins: random() < favourite === aFavourite, loserScore: random() < 0.45 ? 1 : 0 };
}

interface Duel {
  matchId: string;
  stageId: string;
  /** Participants dans l'ordre des places, avec leur tête de série. */
  players: [{ id: string; seed: number }, { id: string; seed: number }];
}

export async function seedDemo(prisma: PrismaService): Promise<void> {
  // Sans le serveur temps réel : personne n'écoute pendant le chargement.
  const live = { bracketUpdated() {}, leaderboardUpdated() {} } as unknown as LiveGateway;
  const tournaments = new TournamentsService(prisma);
  const matches = new MatchesService(prisma, tournaments, live);

  const games = new Map(
    (await prisma.game.findMany({ select: { id: true, slug: true } })).map((g) => [g.slug, g.id]),
  );
  const organizerId = await user('organisation', 'Organisation Epickem');
  const spectators: string[] = [];
  for (const name of SPECTATORS) spectators.push(await user(name, name));

  async function user(name: string, displayName: string): Promise<string> {
    const username = `demo_${name.normalize('NFD').replace(/\W/g, '').toLowerCase()}`;
    const existing = await prisma.user.findUnique({ where: { username }, select: { id: true } });
    if (existing) return existing.id;
    // Mot de passe aléatoire jamais affiché : ces comptes ne servent pas à se connecter.
    const passwordHash = await hashPassword(randomBytes(24).toString('base64url'));
    const created = await prisma.user.create({
      data: { username, displayName, email: `${username}@${DOMAIN}`, passwordHash },
    });
    return created.id;
  }

  /** Chaque spectateur pronostique la plupart des matchs, plutôt pour le favori. */
  async function predict(duels: Duel[]): Promise<void> {
    const rows: Prisma.PredictionCreateManyInput[] = [];
    for (const { matchId, stageId, players } of duels) {
      const [a, b] = players;
      const favourite = a.seed < b.seed ? a : b;
      const outsider = favourite === a ? b : a;
      for (const userId of spectators) {
        if (random() < 0.2) continue;
        const winner = random() < 0.65 ? favourite : outsider;
        const loser = winner === a ? b : a;
        const withScore = random() < 0.5;
        rows.push({
          userId,
          stageId,
          matchId,
          predictedWinnerId: winner.id,
          predictedScore: withScore ? { [winner.id]: 2, [loser.id]: pick([0, 1]) } : undefined,
        });
      }
    }
    await prisma.prediction.createMany({ data: rows, skipDuplicates: true });
  }

  /** Points des pronostics résolus, une entrée par pronostic gagnant. */
  async function award(tournamentId: string): Promise<void> {
    for (const status of ['CORRECT', 'PARTIAL', 'WRONG'] as const) {
      const where = { status, match: { stage: { tournamentId } } };
      await prisma.prediction.updateMany({ where, data: { pointsAwarded: POINTS[status] } });
      if (POINTS[status] === 0) continue;
      const won = await prisma.prediction.findMany({ where, select: { id: true, userId: true } });
      await prisma.pointsEntry.createMany({
        data: won.map(({ id, userId }) => ({
          userId,
          tournamentId,
          reason: 'PREDICTION' as const,
          points: POINTS[status],
          predictionId: id,
        })),
      });
    }
  }

  /** Matchs prêts à jouer : programmés, leurs deux participants connus. */
  async function ready(tournamentId: string): Promise<Duel[]> {
    const rows = await prisma.match.findMany({
      where: { stage: { tournamentId }, status: 'SCHEDULED' },
      orderBy: [{ round: 'asc' }, { position: 'asc' }],
      select: {
        id: true,
        stageId: true,
        participants: {
          orderBy: { slot: 'asc' },
          select: { isBye: true, participant: { select: { id: true, seed: true } } },
        },
      },
    });
    return rows.flatMap((row) => {
      const [a, b] = row.participants.map((slot) => (slot.isBye ? null : slot.participant));
      if (!a || !b) return [];
      const players: Duel['players'] = [
        { id: a.id, seed: a.seed ?? 99 },
        { id: b.id, seed: b.seed ?? 99 },
      ];
      return [{ matchId: row.id, stageId: row.stageId, players }];
    });
  }

  /**
   * Parties FFA : chacun pronostique le vainqueur, puis la partie se joue. Plus la tête de série
   * est bonne, plus elle finit haut et élimine, sans que ce soit joué d'avance.
   */
  async function playLobbies(tournamentId: string, count = Infinity): Promise<void> {
    const games = await prisma.match.findMany({
      where: { stage: { tournamentId }, status: 'SCHEDULED' },
      orderBy: [{ round: 'asc' }, { position: 'asc' }],
      select: {
        id: true,
        stageId: true,
        participants: { select: { participant: { select: { id: true, seed: true } } } },
      },
    });
    for (const [index, game] of games.entries()) {
      const players = game.participants.flatMap((slot) => slot.participant ?? []);
      const favourites = [...players].sort((a, b) => (a.seed ?? 99) - (b.seed ?? 99));
      await prisma.prediction.createMany({
        data: spectators
          .filter(() => random() < 0.7)
          .map((userId) => ({
            userId,
            stageId: game.stageId,
            matchId: game.id,
            predictedWinnerId: pick(favourites.slice(0, 3)).id,
          })),
      });
      if (index >= count) continue;
      const order = players
        .map((player) => ({ player, roll: (player.seed ?? 99) + random() * players.length }))
        .sort((a, b) => a.roll - b.roll);
      await matches.reportRanking(organizerId, tournamentId, game.id, {
        ranking: order.map(({ player }, place) => ({
          participantId: player.id,
          placement: place + 1,
          kills: Math.max(0, Math.round((players.length - place) / 2 + random() * 4 - 2)),
        })),
      });
    }
  }

  async function internal(spec: {
    slug: string;
    name: string;
    game: string;
    format: StageFormat;
    settings: Prisma.InputJsonObject;
    players: string[];
    startsInDays: number;
    /** Matchs joués avant de s'arrêter ; absent : jusqu'au bout. Rien pour un tournoi à lancer. */
    played?: number;
    launch: boolean;
  }): Promise<void> {
    if (await prisma.tournament.findUnique({ where: { slug: spec.slug } })) return;
    const { id } = await prisma.tournament.create({
      data: {
        slug: spec.slug,
        name: spec.name,
        description: 'Tournoi de démonstration : joueurs et résultats sont inventés.',
        status: 'REGISTRATION',
        organizerId,
        gameId: games.get(spec.game) ?? null,
        startsAt: new Date(Date.now() + spec.startsInDays * DAY),
        maxParticipants: 16,
        stages: {
          create: {
            order: 1,
            name: 'Phase principale',
            format: spec.format,
            settings: spec.settings,
          },
        },
        participants: {
          create: spec.players.map((displayName, index) => ({ displayName, seed: index + 1 })),
        },
      },
    });
    if (!spec.launch) return;

    await matches.start(organizerId, id);
    if (spec.format === 'FREE_FOR_ALL') {
      await playLobbies(id, spec.played);
      await award(id);
      return;
    }
    let played = 0;
    for (;;) {
      const duels = await ready(id);
      await predict(duels);
      if (duels.length === 0) {
        const { status } = await prisma.tournament.findUniqueOrThrow({ where: { id } });
        // Ronde suisse : la ronde suivante se tire une fois la précédente jouée.
        if (spec.format !== 'SWISS' || status !== 'IN_PROGRESS') break;
        await matches.nextRound(organizerId, id);
        continue;
      }
      if (played === spec.played) break;
      for (const { matchId, players } of duels.slice(0, (spec.played ?? Infinity) - played)) {
        const { aWins, loserScore } = play(players[0].seed, players[1].seed);
        const scores: [number, number] = aWins ? [2, loserScore] : [loserScore, 2];
        await matches.reportResult(organizerId, id, matchId, { scores });
        played++;
      }
    }
    await award(id);
  }

  await internal({
    slug: 'demo-ronde-suisse-rocket',
    name: 'Ronde suisse Rocket League',
    game: 'rocket-league',
    format: 'SWISS',
    settings: { bestOf: 3, seeding: 'MANUAL', rounds: 3, tieBreaker: 'BUCHHOLZ' },
    players: ['Turbo', 'Aérien', 'Flip Reset', 'Boost', 'Démo', 'Kickoff', 'Plafond', 'Wavedash'],
    startsInDays: -3,
    launch: true,
  });
  await internal({
    slug: 'demo-double-elimination-smash',
    name: 'Double élimination Smash',
    game: 'super-smash-bros-ultimate',
    format: 'DOUBLE_ELIMINATION',
    settings: { bestOf: 3, seeding: 'MANUAL', finalBestOf: 5, grandFinalReset: true },
    players: ['Mistigri', 'Pomme', 'Kaiju', 'Fennec', 'Brindille', 'Yuzu', 'Ombre', 'Galet'],
    startsInDays: 0,
    // En cours : il reste de quoi saisir et pronostiquer pendant la démo.
    played: 8,
    launch: true,
  });
  await internal({
    slug: 'demo-ffa-fortnite',
    name: 'FFA Fortnite',
    game: 'fortnite',
    format: 'FREE_FOR_ALL',
    settings: {
      seeding: 'MANUAL',
      lobbySize: 6,
      rounds: 3,
      pointsPerKill: 1,
      placementPoints: [10, 7, 5, 3, 2, 1],
    },
    players: [
      'Tempête', 'Butin', 'Planeur', 'Bus', 'Zone', 'Lunette',
      'Cabane', 'Rampe', 'Piolet', 'Bouclier', 'Coffre', 'Lama',
    ], // prettier-ignore
    startsInDays: 0,
    // 2 lobbies de 6, 3 parties chacun : 4 parties jouées, 2 à venir.
    played: 4,
    launch: true,
  });

  // --- Tournois start.gg importés ---------------------------------------------------------
  const sources = [
    imported({
      eventId: 990001,
      event: 'open-des-hiboux/event/cs2-5v5',
      name: 'Open des Hiboux',
      game: 'Counter-Strike 2',
      participantType: 'TEAM',
      players: [
        'Les Hiboux', 'Bastion', 'Nordiques', 'Salamandres',
        'Verdict', 'Escadrille', 'Brouillard', 'Les Grizzlis',
      ], // prettier-ignore
      daysAgo: 12,
    }),
    imported({
      eventId: 990002,
      event: 'coupe-de-la-maree/event/lol-5v5',
      name: 'Coupe de la Marée',
      game: 'League of Legends',
      participantType: 'TEAM',
      players: [
        'Phénix', 'Marée Haute', 'Coyotes', 'Givre',
        'Vertige', 'Corsaires', 'Dragons de Brest', 'Cobalt',
      ], // prettier-ignore
      daysAgo: 20,
    }),
  ];
  const connector: TournamentConnector = {
    id: 'startgg',
    capabilities: { seeds: true, games: false, characters: false, maps: false },
    search: () => Promise.resolve([]),
    resolveUrl: (url) => Promise.resolve(sources.find((source) => source.url === url) ?? null),
    fetchTournament: (ref) =>
      Promise.resolve(sources.find((source) => source.externalId === ref.externalId)!),
  };
  const importer = new ImportService(prisma, tournaments, live, [connector]);

  for (const source of sources) {
    const known = await prisma.externalSource.findUnique({
      where: { connector_externalId: { connector: 'startgg', externalId: source.externalId } },
    });
    if (known) continue;
    const { id, slug } = await importer.importFromUrl(source.url, organizerId);
    // Un tournoi importé n'a pas d'organisateur : ses pronostics se résolvent ici, sur ses scores.
    const done = await prisma.match.findMany({
      where: { stage: { tournamentId: id } },
      orderBy: [{ round: 'asc' }, { position: 'asc' }],
      select: {
        id: true,
        stageId: true,
        participants: {
          orderBy: { slot: 'asc' },
          select: { participantId: true, score: true, isWinner: true, participant: true },
        },
      },
    });
    await predict(
      done.map((match) => ({
        matchId: match.id,
        stageId: match.stageId,
        players: match.participants.map((slot) => ({
          id: slot.participantId as string,
          seed: slot.participant?.seed ?? 99,
        })) as Duel['players'],
      })),
    );
    for (const match of done) {
      const winnerId = match.participants.find((slot) => slot.isWinner)?.participantId;
      if (!winnerId) continue;
      const scores = Object.fromEntries(
        match.participants.map((slot) => [slot.participantId as string, slot.score ?? 0]),
      );
      const predictions = await prisma.prediction.findMany({ where: { matchId: match.id } });
      for (const outcome of ['CORRECT', 'PARTIAL', 'WRONG'] as const) {
        const ids = predictions
          .filter((prediction) => predictionOutcome(prediction, { winnerId, scores }) === outcome)
          .map((prediction) => prediction.id);
        await prisma.prediction.updateMany({
          where: { id: { in: ids } },
          data: { status: outcome },
        });
      }
    }
    await award(id);
    const champion = done.at(-1)?.participants.find((slot) => slot.isWinner)?.participantId;
    await pickem(id, slug, champion ?? undefined);
  }

  /** Pick'em « Qui remporte le tournoi ? », résolu par la finale. */
  async function pickem(tournamentId: string, slug: string, winnerId: string | undefined) {
    if (!winnerId) return;
    const participants = await prisma.participant.findMany({
      where: { tournamentId },
      orderBy: { seed: 'asc' },
      select: { id: true, displayName: true },
    });
    const { startsAt } = await prisma.tournament.findUniqueOrThrow({ where: { slug } });
    const question = await prisma.pickemQuestion.create({
      data: {
        tournamentId,
        template: 'RANKING',
        prompt: 'Qui remporte le tournoi ?',
        config: { rank: 1 },
        choices: participants.map(({ id, displayName }) => ({ id, label: displayName })),
        points: PICKEM_POINTS,
        closesAt: startsAt ?? new Date(),
        status: 'RESOLVED',
        resolution: { participantId: winnerId },
      },
    });
    for (const userId of spectators) {
      // Les favoris d'abord : les têtes de série 1 à 4 sont les plus choisies.
      const choice = random() < 0.7 ? pick(participants.slice(0, 4)) : pick(participants);
      const correct = choice.id === winnerId;
      const answer = await prisma.pickemAnswer.create({
        data: {
          questionId: question.id,
          userId,
          value: { participantId: choice.id },
          status: correct ? 'CORRECT' : 'WRONG',
          pointsAwarded: correct ? PICKEM_POINTS : 0,
        },
      });
      if (correct) {
        await prisma.pointsEntry.create({
          data: {
            userId,
            tournamentId,
            reason: 'PICKEM',
            points: PICKEM_POINTS,
            pickemAnswerId: answer.id,
          },
        });
      }
    }
  }
}

/** Tournoi terminé, à 8 en élimination simple, tel que le connecteur start.gg le normalise. */
function imported(spec: {
  /** Identifiant d'épreuve start.gg, inventé. */
  eventId: number;
  event: string;
  name: string;
  game: string;
  participantType: ParticipantType;
  players: string[];
  daysAgo: number;
}): NormalizedTournament {
  const externalId = String(spec.eventId);
  const start = Date.now() - spec.daysAgo * DAY;
  const at = (hours: number) => new Date(start + hours * 3600_000).toISOString();
  const players = spec.players.map((displayName, index) => ({
    externalId: `${externalId}-${index + 1}`,
    displayName,
    seed: index + 1,
  }));
  // Placement classique d'un arbre à 8 : 1-8, 4-5, 2-7, 3-6.
  let entrants = [1, 8, 4, 5, 2, 7, 3, 6].map((seed) => players[seed - 1]!);
  const matches: NormalizedMatch[] = [];
  for (let round = 1; entrants.length > 1; round++) {
    const winners: typeof entrants = [];
    for (let position = 1; position <= entrants.length / 2; position++) {
      const [a, b] = [entrants[position * 2 - 2]!, entrants[position * 2 - 1]!];
      const { aWins, loserScore } = play(a.seed, b.seed);
      winners.push(aWins ? a : b);
      const last = entrants.length === 2;
      matches.push({
        externalId: `${externalId}-r${round}-${position}`,
        round,
        position,
        bracketSide: null,
        groupLabel: null,
        bestOf: 3,
        status: 'COMPLETED',
        scheduledAt: at(round * 2),
        startedAt: at(round * 2),
        completedAt: at(round * 2 + 1),
        slots: [
          { participantExternalId: a.externalId, score: aWins ? 2 : loserScore, isWinner: aWins },
          { participantExternalId: b.externalId, score: aWins ? loserScore : 2, isWinner: !aWins },
        ],
        winnerNextExternalId: last
          ? null
          : `${externalId}-r${round + 1}-${Math.ceil(position / 2)}`,
        loserNextExternalId: null,
      });
    }
    entrants = winners;
  }
  return {
    connector: 'startgg',
    externalId,
    url: `https://www.start.gg/tournament/${spec.event}`,
    name: spec.name,
    game: spec.game,
    status: 'COMPLETED',
    startsAt: at(0),
    endsAt: at(10),
    locationType: 'ONLINE',
    location: null,
    participantType: spec.participantType,
    teamSizeMin: spec.participantType === 'TEAM' ? 5 : null,
    teamSizeMax: spec.participantType === 'TEAM' ? 5 : null,
    stages: [
      { name: 'Arbre principal', format: 'SINGLE_ELIMINATION', status: 'COMPLETED', matches },
    ],
    participants: players,
  };
}
