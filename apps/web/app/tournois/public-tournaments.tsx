'use client';

import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';

import { RegistrationAction, useRegistrationContext } from './registration-action';
import { TournamentCard, TournamentGrid } from './tournament-card';
import styles from './tournois.module.css';
import { useTournamentList } from './use-tournament-list';

/**
 * Filtres de la liste ; le premier, par défaut, montre ce qu'il y a à suivre. Le filtre choisi
 * est dans l'adresse (`?statut=en-cours`) : le lien se partage et le bouton Retour le retrouve.
 */
const FILTERS = [
  {
    key: 'a-suivre',
    status: 'IN_PROGRESS,REGISTRATION',
    label: 'À suivre',
    empty: 'Aucun tournoi en cours ni à venir.',
  },
  { key: 'en-cours', status: 'IN_PROGRESS', label: 'En cours', empty: 'Aucun tournoi en cours.' },
  { key: 'a-venir', status: 'REGISTRATION', label: 'À venir', empty: 'Aucun tournoi à venir.' },
  { key: 'termines', status: 'COMPLETED', label: 'Terminés', empty: 'Aucun tournoi terminé.' },
  { key: 'tous', status: '', label: 'Tous', empty: 'Aucun tournoi pour le moment.' },
] as const;

export function PublicTournaments() {
  const router = useRouter();
  const pathname = usePathname();
  const requested = useSearchParams().get('statut');
  const filter = FILTERS.find((item) => item.key === requested) ?? FILTERS[0];
  const setFilter = (item: (typeof FILTERS)[number]) =>
    router.replace(item === FILTERS[0] ? pathname : `${pathname}?statut=${item.key}`, {
      scroll: false,
    });
  const list = useTournamentList('/tournaments', filter.status || undefined);
  const { context, reload } = useRegistrationContext();

  return (
    <>
      <div role="group" aria-label="Afficher les tournois" className={styles.filters}>
        {FILTERS.map((item) => (
          <button
            key={item.label}
            type="button"
            className={styles.filter}
            aria-pressed={item === filter}
            onClick={() => setFilter(item)}
          >
            {item.label}
          </button>
        ))}
      </div>
      <TournamentGrid
        list={list}
        empty={
          <>
            <p>{filter.empty}</p>
            <Link href="/tournois/nouveau" className={styles.primary}>
              Organiser un tournoi
            </Link>
          </>
        }
      >
        {(tournament) => (
          <TournamentCard
            tournament={tournament}
            showOrganizer
            href={`/tournois/voir/${tournament.slug}`}
            actions={
              <RegistrationAction
                tournament={tournament}
                context={context}
                onChange={() => Promise.all([reload(), list.reload()])}
              />
            }
          />
        )}
      </TournamentGrid>
    </>
  );
}
