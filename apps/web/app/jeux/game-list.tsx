'use client';

import Link from 'next/link';
import type { GameSummary } from '@epickem/shared';

import styles from '../tournois/tournament-form.module.css';
import { Async, useApi } from '../use-api';

export function GameList() {
  const games = useApi<GameSummary[]>('/games', 0);
  return (
    <>
      <p>
        Chaque jeu décrit les statistiques relevées à chaque manche : personnage, carte, kills,
        buts, MVP… <Link href="/jeux/nouveau">Déclarer un jeu</Link>
      </p>
      <Async loaded={games} what="les jeux">
        {(list) => (
          <ul className={styles.gameList}>
            {list.map((game) => (
              <li key={game.id}>
                <Link href={`/jeux/${game.slug}`}>{game.name}</Link>
              </li>
            ))}
          </ul>
        )}
      </Async>
    </>
  );
}
