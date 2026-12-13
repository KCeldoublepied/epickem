import type { Metadata } from 'next';

import { SiteHeader } from '../site-header';
import styles from '../tournois/tournament-form.module.css';
import { GameList } from './game-list';

export const metadata: Metadata = { title: 'Jeux' };

/** Jeux de la plateforme et statistiques relevées à chaque manche (#13). */
export default function GamesPage() {
  return (
    <div className={styles.page}>
      <SiteHeader />
      <main className={styles.main}>
        <h1 className={styles.title}>Jeux</h1>
        <GameList />
      </main>
    </div>
  );
}
