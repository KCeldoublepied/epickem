import type { Metadata } from 'next';

import { SiteHeader } from '../site-header';
import styles from '../tournois/tournois.module.css';
import { Leaderboards } from './leaderboards';

export const metadata: Metadata = { title: 'Classements' };

/** Classements des pronostiqueurs : général et par saison (#20). */
export default function LeaderboardsPage() {
  return (
    <div className={styles.page}>
      <SiteHeader />
      <main className={styles.main}>
        <div className={styles.heading}>
          <div>
            <h1 className={styles.title}>Classements</h1>
            <p className={styles.intro}>
              Les meilleurs pronostiqueurs, tous tournois publics confondus ou sur une saison. Le
              classement de chaque tournoi se trouve sur sa page.
            </p>
          </div>
        </div>
        <Leaderboards />
      </main>
    </div>
  );
}
