import type { Metadata } from 'next';
import Link from 'next/link';

import { SiteHeader } from '../../site-header';
import { ImportTournamentForm } from '../import-tournament-form';
import styles from '../tournament-form.module.css';

export const metadata: Metadata = { title: 'Importer un tournoi' };

/** Import d'un tournoi depuis start.gg, par son adresse ou par recherche (#23). */
export default function ImportTournamentPage() {
  return (
    <div className={styles.page}>
      <SiteHeader />
      <main className={styles.main}>
        <nav aria-label="Fil d'Ariane" className={styles.breadcrumb}>
          <Link href="/tournois">Tournois</Link> /{' '}
          <span aria-current="page">Importer un tournoi</span>
        </nav>
        <h1 className={styles.title}>Importer un tournoi</h1>
        <ImportTournamentForm />
      </main>
    </div>
  );
}
