'use client';

import type { TournamentRegistration } from '@epickem/shared';

import formStyles from '../../tournois/tournament-form.module.css';
import { useApi } from '../../use-api';
import styles from './dashboard.module.css';

/**
 * Tournoi aux inscriptions ouvertes : où en sont les inscrits, et ce qu'il reste à faire avant
 * de le lancer. Le bouton dit pourquoi il est indisponible plutôt que de rester muet.
 */
export function NextStep({
  tournamentId,
  canStart,
  onStart,
  onReview,
}: {
  tournamentId: string;
  /** Faux tant que des réglages ne sont pas enregistrés ou qu'une action est en cours. */
  canStart: boolean;
  onStart: () => void;
  /** Ouvre la section des inscriptions, où se valident les demandes en attente. */
  onReview: () => void;
}) {
  const items = useApi<TournamentRegistration[]>(
    `/me/tournaments/${tournamentId}/registrations`,
    0,
  ).data;
  const confirmed = items?.filter((item) => item.participantId !== null).length ?? 0;
  const pending = items?.filter((item) => item.status === 'PENDING').length ?? 0;
  const waiting = items?.filter((item) => item.status === 'WAITLISTED').length ?? 0;
  const enough = confirmed >= 2;

  return (
    <section className={styles.panel} aria-labelledby="etape-titre">
      <h2 id="etape-titre">Prochaine étape : lancer le tournoi</h2>
      {items === undefined ? (
        <p className={formStyles.hint} role="status">
          Chargement des inscriptions…
        </p>
      ) : (
        <>
          <p className="tabular">
            <strong>
              {confirmed} participant{confirmed > 1 ? 's' : ''} confirmé{confirmed > 1 ? 's' : ''}
            </strong>
            {pending > 0 && ` · ${pending} en attente de validation`}
            {waiting > 0 && ` · ${waiting} en liste d’attente`}
          </p>
          {pending > 0 && (
            <p>
              <button type="button" className={styles.link} onClick={onReview}>
                Valider ou refuser {pending > 1 ? 'les demandes' : 'la demande'} en attente
              </button>
            </p>
          )}
          <p>
            Au lancement, les inscriptions se ferment et l’arbre est tiré avec les participants
            confirmés. Vous saisirez ensuite les résultats depuis cette page.
          </p>
          <div>
            <button
              type="button"
              className={formStyles.submit}
              disabled={!enough || !canStart}
              aria-describedby="etape-aide"
              onClick={onStart}
            >
              Lancer le tournoi
            </button>
          </div>
          <p id="etape-aide" className={formStyles.hint}>
            {!enough
              ? 'Il faut au moins 2 participants confirmés pour lancer le tournoi.'
              : !canStart
                ? 'Enregistrez vos modifications avant de lancer le tournoi.'
                : 'Ce n’est pas réversible : une confirmation vous sera demandée.'}
          </p>
        </>
      )}
    </section>
  );
}
