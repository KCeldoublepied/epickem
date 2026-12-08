import type { LocationType, TournamentStatus, TournamentSummary } from '@epickem/shared';

/** Libellé affiché pour chaque statut de tournoi visible du public. */
export const STATUS_LABELS: Record<TournamentStatus, string> = {
  DRAFT: 'Brouillon',
  REGISTRATION: 'Inscriptions ouvertes',
  IN_PROGRESS: 'En cours',
  COMPLETED: 'Terminé',
  CANCELLED: 'Annulé',
};

export const LOCATION_LABELS: Record<LocationType, string> = {
  ONLINE: 'En ligne',
  ONSITE: 'Sur place',
  HYBRID: 'En ligne et sur place',
};

const dateFormat = new Intl.DateTimeFormat('fr-FR', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'Europe/Paris',
});

/** « sam. 12 déc., 14:00 », ou « Date à venir » si l'organisateur ne l'a pas encore fixée. */
export function formatStart(iso: string | null): string {
  return iso ? dateFormat.format(new Date(iso)) : 'Date à venir';
}

/** « 12 équipes », « 5 / 16 joueurs ». */
export function formatParticipants(
  tournament: Pick<TournamentSummary, 'participantCount' | 'maxParticipants' | 'participantType'>,
): string {
  const noun = tournament.participantType === 'TEAM' ? 'équipe' : 'joueur';
  const { participantCount: count, maxParticipants: max } = tournament;
  const plural = (max ?? count) > 1 ? 's' : '';
  return max ? `${count} / ${max} ${noun}${plural}` : `${count} ${noun}${plural}`;
}
