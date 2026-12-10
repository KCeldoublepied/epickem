import type { AuditAction, AuditSnapshots } from '@epickem/shared';
import type { Prisma } from '../generated/prisma/client';

type Client = Pick<Prisma.TransactionClient, 'auditLog'>;

/**
 * Consigne une action sensible (#26). À appeler dans la transaction de l'action : l'entrée
 * n'existe que si l'action a vraiment eu lieu, et l'action n'a pas lieu sans son entrée.
 */
export async function recordAudit<A extends AuditAction>(
  client: Client,
  entry: {
    action: A;
    actorId: string | null;
    tournamentId: string;
    entityType: 'tournament' | 'match' | 'registration';
    entityId: string;
  } & AuditSnapshots[A],
): Promise<void> {
  const { action, actorId, tournamentId, entityType, entityId, before, after } = entry;
  await client.auditLog.create({
    data: {
      action,
      actorId,
      tournamentId,
      entityType,
      entityId,
      // Pas d'instantané : la colonne reste vide (NULL SQL).
      before: (before ?? undefined) as Prisma.InputJsonValue | undefined,
      after: (after ?? undefined) as Prisma.InputJsonValue | undefined,
    },
  });
}
