import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';

import { SiteHeader } from '../site-header';
import { PublicTournaments } from './public-tournaments';
import styles from './tournois.module.css';

export const metadata: Metadata = { title: 'Tournois' };

/** Tous les tournois publics et publiés. */
export default function TournamentsPage() {
  return (
    <div className={styles.page}>
      <SiteHeader />
      <main className={styles.main}>
        <div className={styles.heading}>
          <div>
            <h1 className={styles.title}>Tournois</h1>
            <p className={styles.intro}>
              Les tournois ouverts, en cours et terminés. Inscrivez-vous pour jouer, ou suivez-les
              pour pronostiquer.
            </p>
          </div>
          <Link href="/tournois/importer" className={styles.secondaryLink}>
            Importer depuis start.gg
          </Link>
        </div>
        {/* Suspense : la liste lit son filtre dans l'adresse, connue seulement côté navigateur. */}
        <Suspense>
          <PublicTournaments />
        </Suspense>
      </main>
    </div>
  );
}
