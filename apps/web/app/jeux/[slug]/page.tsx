import type { Metadata } from 'next';

import { SiteHeader } from '../../site-header';
import styles from '../../tournois/tournament-form.module.css';
import { GameView } from './game-view';

export const metadata: Metadata = { title: 'Jeu' };

export default async function GamePage({ params }: PageProps<'/jeux/[slug]'>) {
  const { slug } = await params;
  return (
    <div className={styles.page}>
      <SiteHeader />
      <main className={styles.main}>
        <GameView slug={slug} />
      </main>
    </div>
  );
}
