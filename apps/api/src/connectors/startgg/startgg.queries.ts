import { z } from 'zod';

// Requêtes GraphQL envoyées à start.gg, avec le schéma Zod de chaque réponse : une réponse
// inattendue est refusée à l'entrée, jamais écrite en base.
// Référence : https://developer.start.gg/reference/query.doc.html

/** Les identifiants start.gg arrivent en nombre ou en texte ("preview_…" avant le tirage). */
const id = z.union([z.string(), z.number()]).transform(String);
/** Date en secondes depuis 1970. */
const timestamp = z.number().nullish();

export const SEARCH_QUERY = /* GraphQL */ `
  query Search($name: String!) {
    tournaments(query: { perPage: 8, filter: { name: $name } }) {
      nodes {
        name
        events {
          id
          name
          slug
          startAt
          numEntrants
          videogame {
            name
          }
        }
      }
    }
  }
`;

export const searchSchema = z.object({
  tournaments: z
    .object({
      nodes: z
        .array(
          z.object({
            name: z.string(),
            events: z
              .array(
                z.object({
                  id,
                  name: z.string(),
                  slug: z.string(),
                  startAt: timestamp,
                  numEntrants: z.number().nullish(),
                  videogame: z.object({ name: z.string() }).nullish(),
                }),
              )
              .nullish(),
          }),
        )
        .nullish(),
    })
    .nullish(),
});

const eventRef = z.object({ id, name: z.string(), slug: z.string() });

export const EVENT_REF_QUERY = /* GraphQL */ `
  query EventRef($slug: String!) {
    event(slug: $slug) {
      id
      name
      slug
    }
  }
`;

export const eventRefSchema = z.object({ event: eventRef.nullish() });

export const TOURNAMENT_EVENTS_QUERY = /* GraphQL */ `
  query TournamentEvents($slug: String!) {
    tournament(slug: $slug) {
      events {
        id
        name
        slug
      }
    }
  }
`;

export const tournamentEventsSchema = z.object({
  tournament: z.object({ events: z.array(eventRef).nullish() }).nullish(),
});

export const EVENT_QUERY = /* GraphQL */ `
  query Event($id: ID!) {
    event(id: $id) {
      name
      slug
      state
      startAt
      isOnline
      teamRosterSize {
        minPlayers
        maxPlayers
      }
      videogame {
        name
      }
      tournament {
        name
        endAt
        city
        venueName
      }
      phases {
        id
        name
        bracketType
        phaseOrder
        state
        groupCount
      }
    }
  }
`;

const rawEvent = z.object({
  name: z.string(),
  slug: z.string(),
  state: z.string().nullish(),
  startAt: timestamp,
  isOnline: z.boolean().nullish(),
  teamRosterSize: z
    .object({ minPlayers: z.number().nullish(), maxPlayers: z.number().nullish() })
    .nullish(),
  videogame: z.object({ name: z.string() }).nullish(),
  tournament: z
    .object({
      name: z.string(),
      endAt: timestamp,
      city: z.string().nullish(),
      venueName: z.string().nullish(),
    })
    .nullish(),
  phases: z
    .array(
      z.object({
        id,
        name: z.string(),
        bracketType: z.string().nullish(),
        phaseOrder: z.number().nullish(),
        state: z.string().nullish(),
        groupCount: z.number().nullish(),
      }),
    )
    .nullish(),
});
export type RawEvent = z.infer<typeof rawEvent>;

export const eventSchema = z.object({ event: rawEvent.nullish() });

const pageInfo = z.object({ totalPages: z.number().nullish() }).nullish();

export const ENTRANTS_QUERY = /* GraphQL */ `
  query Entrants($id: ID!, $page: Int!, $perPage: Int!) {
    event(id: $id) {
      entrants(query: { page: $page, perPage: $perPage }) {
        pageInfo {
          totalPages
        }
        nodes {
          id
          name
          initialSeedNum
        }
      }
    }
  }
`;

const rawEntrant = z.object({
  id,
  name: z.string().nullish(),
  initialSeedNum: z.number().nullish(),
});
export type RawEntrant = z.infer<typeof rawEntrant>;

export const entrantsSchema = z.object({
  event: z
    .object({ entrants: z.object({ pageInfo, nodes: z.array(rawEntrant).nullish() }).nullish() })
    .nullish(),
});

export const SETS_QUERY = /* GraphQL */ `
  query Sets($id: ID!, $page: Int!, $perPage: Int!) {
    event(id: $id) {
      sets(page: $page, perPage: $perPage, sortType: ROUND) {
        pageInfo {
          totalPages
        }
        nodes {
          id
          round
          fullRoundText
          identifier
          state
          startAt
          startedAt
          completedAt
          winnerId
          totalGames
          phaseGroup {
            displayIdentifier
            phase {
              id
            }
          }
          slots {
            slotIndex
            prereqId
            prereqType
            prereqPlacement
            entrant {
              id
            }
            standing {
              stats {
                score {
                  value
                }
              }
            }
          }
        }
      }
    }
  }
`;

const rawSet = z.object({
  id,
  /** Positif dans l'arbre des vainqueurs, négatif dans celui des perdants. */
  round: z.number().nullish(),
  fullRoundText: z.string().nullish(),
  /** Lettre du match dans sa poule : "A", "B"… "AA". */
  identifier: z.string().nullish(),
  /** 1 créé, 2 en cours, 3 terminé, 4 prêt, 6 appelé, 7 en file. */
  state: z.number().nullish(),
  startAt: timestamp,
  startedAt: timestamp,
  completedAt: timestamp,
  winnerId: id.nullish(),
  totalGames: z.number().nullish(),
  phaseGroup: z
    .object({
      displayIdentifier: z.string().nullish(),
      phase: z.object({ id }).nullish(),
    })
    .nullish(),
  slots: z
    .array(
      z.object({
        slotIndex: z.number().nullish(),
        prereqId: id.nullish(),
        prereqType: z.string().nullish(),
        /** 1 : le vainqueur du match précédent vient ici ; 2 : le perdant. */
        prereqPlacement: z.number().nullish(),
        entrant: z.object({ id }).nullish(),
        standing: z
          .object({
            stats: z
              .object({ score: z.object({ value: z.number().nullish() }).nullish() })
              .nullish(),
          })
          .nullish(),
      }),
    )
    .nullish(),
});
export type RawSet = z.infer<typeof rawSet>;

export const setsSchema = z.object({
  event: z
    .object({ sets: z.object({ pageInfo, nodes: z.array(rawSet).nullish() }).nullish() })
    .nullish(),
});
