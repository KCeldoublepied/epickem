import {
  BadGatewayException,
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import type {
  BracketSide,
  ConnectorCapabilities,
  ExternalTournamentRef,
  ExternalTournamentSummary,
  MatchStatus,
  NormalizedMatch,
  NormalizedStage,
  NormalizedTournament,
  StageFormat,
  StageStatus,
  TournamentConnector,
  TournamentStatus,
} from '@epickem/shared';
import type { z } from 'zod';
import { ENV, type Env } from '../../config/env';
import {
  ENTRANTS_QUERY,
  entrantsSchema,
  EVENT_QUERY,
  EVENT_REF_QUERY,
  eventRefSchema,
  eventSchema,
  type RawEntrant,
  type RawEvent,
  type RawSet,
  SEARCH_QUERY,
  searchSchema,
  SETS_QUERY,
  setsSchema,
  TOURNAMENT_EVENTS_QUERY,
  tournamentEventsSchema,
} from './startgg.queries';

const API_URL = 'https://api.start.gg/gql/alpha';
const SITE_URL = 'https://www.start.gg';
const CONNECTOR_ID = 'startgg';

/** Tentatives supplémentaires après une panne réseau, une erreur 5xx ou une limitation (429). */
const MAX_RETRIES = 3;
const REQUEST_TIMEOUT_MS = 15_000;
// start.gg refuse une requête qui renvoie plus de 1 000 objets : un match en compte une douzaine.
const SETS_PER_PAGE = 40;
const ENTRANTS_PER_PAGE = 250;

const FORMATS: Record<string, StageFormat> = {
  SINGLE_ELIMINATION: 'SINGLE_ELIMINATION',
  DOUBLE_ELIMINATION: 'DOUBLE_ELIMINATION',
  ROUND_ROBIN: 'ROUND_ROBIN',
  SWISS: 'SWISS',
};

const isoDate = (seconds: number | null | undefined) =>
  seconds ? new Date(seconds * 1000).toISOString() : null;

const eventUrl = (slug: string) => `${SITE_URL}/${slug}`;

/**
 * Connecteur start.gg (ADR-0007). Chez start.gg, un tournoi regroupe plusieurs épreuves
 * (« events »), une par jeu : c'est l'épreuve qui correspond à un tournoi de la plateforme.
 */
@Injectable()
export class StartggConnector implements TournamentConnector {
  readonly id = CONNECTOR_ID;
  readonly capabilities: ConnectorCapabilities = {
    seeds: true,
    games: false,
    characters: false,
    maps: false,
  };
  /** Attente avant la première nouvelle tentative ; elle double à chaque essai. */
  retryDelayMs = 1000;
  private readonly logger = new Logger(StartggConnector.name);

  constructor(@Inject(ENV) private readonly env: Env) {}

  async search(query: string): Promise<ExternalTournamentSummary[]> {
    const data = await this.request(searchSchema, SEARCH_QUERY, { name: query });
    return (data.tournaments?.nodes ?? []).flatMap((tournament) =>
      (tournament.events ?? []).map((event) => ({
        connector: CONNECTOR_ID,
        externalId: event.id,
        url: eventUrl(event.slug),
        name: `${tournament.name} — ${event.name}`,
        game: event.videogame?.name ?? null,
        startsAt: isoDate(event.startAt),
        participantCount: event.numEntrants ?? null,
      })),
    );
  }

  async resolveUrl(url: string): Promise<ExternalTournamentRef | null> {
    const slugs = parseUrl(url);
    if (!slugs) return null;
    const notFound = new NotFoundException('Tournoi introuvable sur start.gg');

    if (slugs.event) {
      const slug = `tournament/${slugs.tournament}/event/${slugs.event}`;
      const { event } = await this.request(eventRefSchema, EVENT_REF_QUERY, { slug });
      if (!event) throw notFound;
      return { connector: CONNECTOR_ID, externalId: event.id, url: eventUrl(event.slug) };
    }

    const data = await this.request(tournamentEventsSchema, TOURNAMENT_EVENTS_QUERY, {
      slug: slugs.tournament,
    });
    const events = data.tournament?.events ?? [];
    const [event] = events;
    if (!event) throw notFound;
    if (events.length > 1) {
      const names = events.map(({ name }) => name).join(', ');
      throw new BadRequestException({
        message: 'Données invalides',
        issues: [
          {
            path: 'url',
            message: `Ce tournoi a plusieurs épreuves (${names}) : collez l'adresse de celle à importer.`,
          },
        ],
      });
    }
    return { connector: CONNECTOR_ID, externalId: event.id, url: eventUrl(event.slug) };
  }

  async fetchTournament(ref: ExternalTournamentRef): Promise<NormalizedTournament> {
    const id = ref.externalId;
    const { event } = await this.request(eventSchema, EVENT_QUERY, { id });
    if (!event) throw new NotFoundException('Tournoi introuvable sur start.gg');

    const entrants = await this.pages(async (page) => {
      const data = await this.request(entrantsSchema, ENTRANTS_QUERY, {
        id,
        page,
        perPage: ENTRANTS_PER_PAGE,
      });
      return data.event?.entrants;
    });
    const sets = await this.pages(async (page) => {
      const data = await this.request(setsSchema, SETS_QUERY, { id, page, perPage: SETS_PER_PAGE });
      return data.event?.sets;
    });

    const ignored = (event.phases ?? []).filter((phase) => !FORMATS[phase.bracketType ?? '']);
    if (ignored.length > 0) {
      const names = ignored.map((phase) => `${phase.name} (${phase.bracketType})`).join(', ');
      this.logger.warn(`Épreuve ${id} : phases au format non géré, ignorées : ${names}`);
    }
    return toNormalizedTournament(ref, event, entrants, sets);
  }

  /** Toutes les pages d'une liste, l'une après l'autre pour ménager la limite de requêtes. */
  private async pages<T>(
    load: (
      page: number,
    ) => Promise<
      { pageInfo?: { totalPages?: number | null } | null; nodes?: T[] | null } | null | undefined
    >,
  ): Promise<T[]> {
    const items: T[] = [];
    for (let page = 1, totalPages = 1; page <= totalPages; page++) {
      const result = await load(page);
      items.push(...(result?.nodes ?? []));
      totalPages = result?.pageInfo?.totalPages ?? 1;
    }
    return items;
  }

  private async request<S extends z.ZodType>(
    schema: S,
    query: string,
    variables: Record<string, unknown>,
  ): Promise<z.output<S>> {
    const token = this.env.STARTGG_API_KEY;
    if (!token) {
      throw new ServiceUnavailableException(
        "L'import start.gg n'est pas configuré sur ce serveur (STARTGG_API_KEY).",
      );
    }

    for (let attempt = 0; ; attempt++) {
      const retry = attempt < MAX_RETRIES;
      const wait = (ms = this.retryDelayMs * 2 ** attempt) =>
        new Promise((resolve) => setTimeout(resolve, ms));

      let response: Response;
      try {
        response = await fetch(API_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ query, variables }),
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
      } catch (error) {
        if (retry) {
          await wait();
          continue;
        }
        this.logger.error(`start.gg injoignable : ${String(error)}`);
        throw new BadGatewayException('start.gg ne répond pas. Réessayez dans un instant.');
      }

      if (response.status === 429 || response.status >= 500) {
        if (retry) {
          const retryAfter = Number(response.headers.get('retry-after'));
          await wait(retryAfter > 0 ? retryAfter * 1000 : undefined);
          continue;
        }
        throw response.status === 429
          ? new ServiceUnavailableException(
              'start.gg limite nos requêtes pour le moment. Réessayez dans une minute.',
            )
          : new BadGatewayException('start.gg ne répond pas. Réessayez dans un instant.');
      }

      const body = (await response.json().catch(() => null)) as {
        data?: unknown;
        errors?: { message?: string }[];
        message?: string;
      } | null;

      if (!response.ok) {
        // Jeton refusé : start.gg répond 400 « Invalid authentication token ».
        this.logger.error(`start.gg a répondu ${response.status} : ${body?.message ?? ''}`);
        if ([401, 403].includes(response.status) || /token/i.test(body?.message ?? '')) {
          throw new ServiceUnavailableException(
            'Le jeton start.gg de ce serveur est refusé (STARTGG_API_KEY).',
          );
        }
        throw new BadGatewayException('start.gg a refusé la requête.');
      }
      if (body?.errors?.length) {
        const messages = body.errors.map(({ message }) => message).join(' ; ');
        this.logger.error(`Erreur GraphQL de start.gg : ${messages}`);
        throw new BadGatewayException('start.gg a refusé la requête.');
      }

      const parsed = schema.safeParse(body?.data);
      if (!parsed.success) {
        this.logger.error(`Réponse inattendue de start.gg : ${parsed.error.message}`);
        throw new BadGatewayException('Réponse inattendue de start.gg.');
      }
      return parsed.data;
    }
  }
}

/** https://www.start.gg/tournament/<tournoi>[/event/<épreuve>][/…] */
export function parseUrl(url: string): { tournament: string; event?: string } | null {
  if (!URL.canParse(url)) return null;
  const { hostname, pathname } = new URL(url);
  if (!/^(www\.)?start\.gg$/.test(hostname)) return null;
  const match = /^\/tournament\/([^/]+)(?:\/event\/([^/]+))?/.exec(pathname);
  if (!match?.[1]) return null;
  return { tournament: match[1], event: match[2] };
}

const TOURNAMENT_STATUSES: Record<string, TournamentStatus> = {
  ACTIVE: 'IN_PROGRESS',
  COMPLETED: 'COMPLETED',
};

const STAGE_STATUSES: Record<string, StageStatus> = {
  ACTIVE: 'IN_PROGRESS',
  COMPLETED: 'COMPLETED',
};

function matchStatus(state: number | null | undefined): MatchStatus {
  if (state === 3) return 'COMPLETED';
  return state === 2 || state === 6 ? 'LIVE' : 'SCHEDULED';
}

function bracketSide(format: StageFormat, set: RawSet): BracketSide | null {
  if (format !== 'DOUBLE_ELIMINATION') return null;
  if (set.fullRoundText?.startsWith('Grand Final')) return 'GRAND_FINAL';
  return (set.round ?? 0) < 0 ? 'LOSERS' : 'WINNERS';
}

/** Ordre des matchs d'un tour : "A" < "B" < … < "Z" < "AA". */
const byIdentifier = (a: RawSet, b: RawSet) => {
  const [x, y] = [a.identifier ?? '', b.identifier ?? ''];
  return x.length - y.length || x.localeCompare(y);
};

/** Tour start.gg d'une clé "poule|côté|tour", en valeur absolue (négatif chez les perdants). */
const roundOf = (key: string) => Math.abs(Number(key.slice(key.lastIndexOf('|') + 1)));

/** Conversion d'une épreuve start.gg vers le modèle normalisé de la plateforme. */
export function toNormalizedTournament(
  ref: ExternalTournamentRef,
  event: RawEvent,
  entrants: RawEntrant[],
  sets: RawSet[],
): NormalizedTournament {
  // Une liste paginée peut répéter un élément si la source change entre deux pages.
  const uniqueSets = [...new Map(sets.map((set) => [set.id, set])).values()];
  const participants = new Map(
    entrants.map((entrant) => [
      entrant.id,
      {
        externalId: entrant.id,
        displayName: entrant.name?.trim() || 'Sans nom',
        seed: entrant.initialSeedNum ?? null,
      },
    ]),
  );

  // Arbre : chaque place dit de quel match vient son occupant, et s'il en est le vainqueur.
  const winnerNext = new Map<string, string>();
  const loserNext = new Map<string, string>();
  for (const set of uniqueSets) {
    for (const slot of set.slots ?? []) {
      if (slot.prereqType !== 'set' || !slot.prereqId) continue;
      (slot.prereqPlacement === 2 ? loserNext : winnerNext).set(slot.prereqId, set.id);
    }
  }

  const phases = (event.phases ?? [])
    .filter((phase) => FORMATS[phase.bracketType ?? ''])
    .sort((a, b) => (a.phaseOrder ?? 0) - (b.phaseOrder ?? 0));

  const stages = phases.map((phase): NormalizedStage => {
    const format = FORMATS[phase.bracketType ?? ''] as StageFormat;
    const hasGroups = (phase.groupCount ?? 1) > 1;
    const rounds = new Map<string, RawSet[]>();
    for (const set of uniqueSets) {
      if (set.phaseGroup?.phase?.id !== phase.id) continue;
      const key = [
        hasGroups ? set.phaseGroup.displayIdentifier : '',
        bracketSide(format, set),
        set.round,
      ].join('|');
      rounds.set(key, [...(rounds.get(key) ?? []), set]);
    }

    // start.gg numérote les tours à sa façon : le tableau perdant d'une phase qui reçoit des
    // qualifiés commence au tour 3, la grande finale suit le dernier tour gagnant. On renumérote
    // à partir de 1 dans chaque poule et chaque côté de l'arbre.
    const roundNumbers = new Map<string, number>();
    const sorted = [...rounds.keys()].sort((a, b) => roundOf(a) - roundOf(b));
    for (const key of sorted) {
      const side = key.slice(0, key.lastIndexOf('|'));
      roundNumbers.set(
        key,
        sorted.filter((other) => other.startsWith(`${side}|`)).indexOf(key) + 1,
      );
    }

    const matches = [...rounds.entries()].flatMap(([key, round]) =>
      round.sort(byIdentifier).map((set, index): NormalizedMatch => {
        const winnerId = set.winnerId ?? null;
        return {
          externalId: set.id,
          round: roundNumbers.get(key) ?? 1,
          position: index + 1,
          bracketSide: bracketSide(format, set),
          groupLabel: hasGroups ? (set.phaseGroup?.displayIdentifier ?? null) : null,
          bestOf: set.totalGames ?? 1,
          status: matchStatus(set.state),
          scheduledAt: isoDate(set.startAt),
          startedAt: isoDate(set.startedAt),
          completedAt: isoDate(set.completedAt),
          slots: [...(set.slots ?? [])]
            .sort((a, b) => (a.slotIndex ?? 0) - (b.slotIndex ?? 0))
            .map((slot) => ({
              participantExternalId: slot.entrant?.id ?? null,
              score: slot.standing?.stats?.score?.value ?? null,
              isWinner: winnerId && slot.entrant ? slot.entrant.id === winnerId : null,
            })),
          winnerNextExternalId: winnerNext.get(set.id) ?? null,
          loserNextExternalId: loserNext.get(set.id) ?? null,
        };
      }),
    );
    return {
      name: phase.name,
      format,
      status: STAGE_STATUSES[phase.state ?? ''] ?? 'PENDING',
      matches,
    };
  });

  const { tournament, teamRosterSize } = event;
  const location = [tournament?.venueName, tournament?.city].filter(Boolean).join(', ') || null;
  return {
    ...ref,
    name: tournament ? `${tournament.name} — ${event.name}` : event.name,
    game: event.videogame?.name ?? null,
    // Une épreuve à venir est publiée : seules les inscriptions y sont fermées (lecture seule).
    status: TOURNAMENT_STATUSES[event.state ?? ''] ?? 'REGISTRATION',
    startsAt: isoDate(event.startAt),
    endsAt: isoDate(tournament?.endAt),
    locationType: event.isOnline === false ? 'ONSITE' : 'ONLINE',
    location,
    participantType: teamRosterSize ? 'TEAM' : 'SOLO',
    teamSizeMin: teamRosterSize?.minPlayers ?? null,
    teamSizeMax: teamRosterSize?.maxPlayers ?? null,
    stages,
    participants: [...participants.values()],
  };
}
