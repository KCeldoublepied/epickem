import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type {
  ExternalTournamentRef,
  ExternalTournamentSummary,
  NormalizedTournament,
  TournamentConnector,
  TournamentSummary,
} from '@epickem/shared';
import { recordAudit } from '../audit/audit';
import type { Prisma } from '../generated/prisma/client';
import { LiveGateway } from '../live/live.gateway';
import { PrismaService } from '../prisma/prisma.service';
import { invalidData, slugify, TournamentsService } from '../tournaments/tournaments.service';

/** Jeton d'injection de la liste des connecteurs enregistrés (ADR-0007). */
export const CONNECTORS = Symbol('CONNECTORS');

// PostgreSQL accepte au plus 32 767 paramètres par requête.
const INSERT_BATCH = 1000;

const toDate = (value: string | null) => (value === null ? null : new Date(value));

/**
 * Import d'un tournoi depuis une source externe. Ce service ne connaît que l'interface
 * TournamentConnector et le modèle normalisé : rien ici n'est propre à start.gg.
 */
@Injectable()
export class ImportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tournaments: TournamentsService,
    private readonly live: LiveGateway,
    @Inject(CONNECTORS) private readonly connectors: TournamentConnector[],
  ) {}

  async search(query: string): Promise<ExternalTournamentSummary[]> {
    const results = await Promise.all(this.connectors.map((connector) => connector.search(query)));
    return results.flat();
  }

  /** Importe le tournoi de cette adresse, ou le met à jour s'il l'a déjà été. */
  async importFromUrl(url: string, actorId: string): Promise<TournamentSummary> {
    for (const connector of this.connectors) {
      const ref = await connector.resolveUrl(url);
      if (ref) return this.import(connector, ref, actorId);
    }
    throw invalidData([
      {
        path: ['url'],
        message:
          'Adresse non reconnue. Exemple : https://www.start.gg/tournament/mon-tournoi/event/mon-epreuve',
      },
    ]);
  }

  private async import(
    connector: TournamentConnector,
    ref: ExternalTournamentRef,
    actorId: string,
  ): Promise<TournamentSummary> {
    let data: NormalizedTournament;
    try {
      data = await connector.fetchTournament(ref);
    } catch (error) {
      // Tournoi déjà importé : il garde ses dernières données, et la panne est notée.
      await this.prisma.externalSource.updateMany({
        where: { connector: ref.connector, externalId: ref.externalId },
        data: {
          syncStatus: 'FAILED',
          lastError: (error instanceof Error ? error.message : String(error)).slice(0, 500),
        },
      });
      throw error;
    }
    // Tout ou rien : un import interrompu ne laisse pas un tournoi à moitié écrit.
    const slug = await this.prisma.$transaction(
      async (tx) => {
        const { id, slug } = await save(tx, data);
        // Une synchronisation peut corriger des scores : elle laisse une trace (#26).
        await recordAudit(tx, {
          action: 'tournament.synced',
          actorId,
          tournamentId: id,
          entityType: 'tournament',
          entityId: id,
          before: null,
          after: { source: data.url },
        });
        return slug;
      },
      { maxWait: 10_000, timeout: 120_000 },
    );
    const tournament = await this.tournaments.findBySlug(slug);
    // Après la transaction : les spectateurs rechargent des données déjà écrites.
    this.live.bracketUpdated(tournament.id);
    return tournament;
  }
}

/**
 * Écrit le tournoi normalisé. Chaque ligne est retrouvée par son identifiant chez la source :
 * relancer un import met à jour le même tournoi, sans doublon.
 */
async function save(
  tx: Prisma.TransactionClient,
  data: NormalizedTournament,
): Promise<{ id: string; slug: string }> {
  const synced = {
    url: data.url,
    syncStatus: 'OK',
    lastSyncedAt: new Date(),
    lastError: null,
  } as const;
  // Deux imports simultanés du même tournoi passent l'un après l'autre : cette ligne les verrouille.
  const source = await tx.externalSource.upsert({
    where: { connector_externalId: { connector: data.connector, externalId: data.externalId } },
    update: synced,
    create: { ...synced, connector: data.connector, externalId: data.externalId },
    select: { id: true },
  });

  const gameSlug = data.game ? slugify(data.game) : null;
  const game =
    data.game && gameSlug
      ? await tx.game.upsert({
          where: { slug: gameSlug },
          update: {},
          create: { name: data.game, slug: gameSlug },
          select: { id: true },
        })
      : null;

  const fields = {
    name: data.name,
    gameId: game?.id ?? null,
    status: data.status,
    startsAt: toDate(data.startsAt),
    endsAt: toDate(data.endsAt),
    locationType: data.locationType,
    location: data.location,
    participantType: data.participantType,
    teamSizeMin: data.teamSizeMin,
    teamSizeMax: data.teamSizeMax,
  };
  const existing = await tx.tournament.findUnique({
    where: { sourceId: source.id },
    select: { id: true },
  });
  // Sans organisateur : personne ne peut modifier un tournoi importé (lecture seule, 02-D).
  const { id: tournamentId, slug } = existing
    ? await tx.tournament.update({ where: { id: existing.id }, data: fields })
    : await tx.tournament.create({
        data: {
          ...fields,
          sourceId: source.id,
          slug: `${slugify(data.name)}-${slugify(data.externalId)}`,
        },
      });

  // --- Participants ---------------------------------------------------------------------
  const knownParticipants = new Map(
    (
      await tx.participant.findMany({
        where: { tournamentId, externalId: { not: null } },
        select: { id: true, externalId: true, displayName: true, seed: true },
      })
    ).map((row) => [row.externalId, row]),
  );
  const participantIds = new Map<string, string>();
  const newParticipants: Prisma.ParticipantCreateManyInput[] = [];
  for (const participant of data.participants) {
    const known = knownParticipants.get(participant.externalId);
    participantIds.set(participant.externalId, known?.id ?? randomUUID());
    const id = participantIds.get(participant.externalId) as string;
    if (!known) {
      newParticipants.push({ ...participant, id, tournamentId });
    } else if (known.displayName !== participant.displayName || known.seed !== participant.seed) {
      const { displayName, seed } = participant;
      await tx.participant.update({ where: { id }, data: { displayName, seed } });
    }
  }
  await tx.participant.createMany({ data: newParticipants });

  // --- Phases et matchs -----------------------------------------------------------------
  const knownMatches = new Map(
    (
      await tx.match.findMany({
        where: { stage: { tournamentId }, externalId: { not: null } },
        select: { id: true, externalId: true },
      })
    ).map((row) => [row.externalId, row.id]),
  );
  const matchIds = new Map<string, string>();
  const newMatches: Prisma.MatchCreateManyInput[] = [];
  const updates: { id: string; data: Prisma.MatchUncheckedUpdateInput }[] = [];
  const slots: Prisma.MatchParticipantCreateManyInput[] = [];
  const allMatches = data.stages.flatMap((stage) => stage.matches);
  for (const match of allMatches) {
    matchIds.set(match.externalId, knownMatches.get(match.externalId) ?? randomUUID());
  }

  for (const [index, stage] of data.stages.entries()) {
    const order = index + 1;
    const stageFields = { name: stage.name, format: stage.format, status: stage.status };
    const { id: stageId } = await tx.stage.upsert({
      where: { tournamentId_order: { tournamentId, order } },
      update: stageFields,
      create: { ...stageFields, tournamentId, order },
      select: { id: true },
    });

    for (const match of stage.matches) {
      const id = matchIds.get(match.externalId) as string;
      const matchFields = {
        stageId,
        round: match.round,
        position: match.position,
        bracketSide: match.bracketSide,
        groupLabel: match.groupLabel,
        bestOf: match.bestOf,
        status: match.status,
        scheduledAt: toDate(match.scheduledAt),
        startedAt: toDate(match.startedAt),
        completedAt: toDate(match.completedAt),
      };
      const links = {
        winnerNextMatchId: matchIds.get(match.winnerNextExternalId ?? '') ?? null,
        loserNextMatchId: matchIds.get(match.loserNextExternalId ?? '') ?? null,
      };
      if (knownMatches.has(match.externalId)) {
        updates.push({ id, data: { ...matchFields, ...links } });
      } else {
        // Les liens s'écrivent après la création : le match suivant doit déjà exister.
        newMatches.push({ ...matchFields, id, externalId: match.externalId });
        if (links.winnerNextMatchId || links.loserNextMatchId) updates.push({ id, data: links });
      }
      match.slots.forEach((slot, slotIndex) =>
        slots.push({
          matchId: id,
          slot: slotIndex + 1,
          participantId: participantIds.get(slot.participantExternalId ?? '') ?? null,
          score: slot.score,
          isWinner: slot.isWinner,
        }),
      );
    }
  }

  // Ce qui n'existe plus chez la source disparaît ici aussi.
  // shortcut: un match supprimé emporte ses pronostics, or start.gg change l'identifiant d'un
  // match au tirage de l'arbre ("preview_…") ; à traiter avec la synchronisation (#41).
  await tx.stage.deleteMany({ where: { tournamentId, order: { gt: data.stages.length } } });
  const kept = new Set(matchIds.values());
  const removed = [...knownMatches.values()].filter((id) => !kept.has(id));
  await tx.match.deleteMany({ where: { id: { in: removed } } });

  for (let i = 0; i < newMatches.length; i += INSERT_BATCH) {
    await tx.match.createMany({ data: newMatches.slice(i, i + INSERT_BATCH) });
  }
  for (const { id, data: matchData } of updates) {
    await tx.match.update({ where: { id }, data: matchData });
  }

  // Les places ne portent aucune donnée de la plateforme : elles sont réécrites d'un bloc.
  await tx.matchParticipant.deleteMany({ where: { match: { stage: { tournamentId } } } });
  for (let i = 0; i < slots.length; i += INSERT_BATCH) {
    await tx.matchParticipant.createMany({ data: slots.slice(i, i + INSERT_BATCH) });
  }

  return { id: tournamentId, slug };
}
