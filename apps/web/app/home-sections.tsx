'use client';

import Link from 'next/link';
import { useId } from 'react';
import { APP_TAGLINE, type Leaderboard, type UserProfile } from '@epickem/shared';

import styles from './home.module.css';
import { TournamentCard } from './tournois/tournament-card';
import listStyles from './tournois/tournois.module.css';
import { useTournamentList } from './tournois/use-tournament-list';
import { ordinal } from './tournois/voir/[slug]/bracket-model';
import { Async, useApi } from './use-api';

/**
 * En-tête de l'accueil. Qui découvre le site lit ce qu'il propose ; qui revient est accueilli
 * par son nom, avec sa place au classement général.
 */
export function HomeHero() {
  const me = useApi<UserProfile>('/me', 0);
  const rank = useApi<Leaderboard>(me.data ? '/leaderboards?limit=1' : null, 0).data?.me;
  const checking = me.data === undefined && me.error === undefined;

  return (
    <section className={styles.hero} aria-labelledby="accueil-titre" aria-busy={checking}>
      {checking ? null : me.data ? (
        <>
          <h1 id="accueil-titre" className={styles.heroTitle}>
            Bonjour {me.data.displayName}
          </h1>
          <p className={styles.heroText}>
            {rank ? (
              <>
                Classement général : <strong>{ordinal(rank.rank)}</strong>, {rank.points} pts. Voici
                ce qui se joue en ce moment.
              </>
            ) : (
              'Voici ce qui se joue en ce moment. Pronostiquez pour entrer au classement.'
            )}
          </p>
          <div className={styles.actions}>
            <Link href="/tournois" className={`${listStyles.secondaryLink} ${listStyles.primary}`}>
              Voir les tournois
            </Link>
            <Link href="/mes-tournois" className={listStyles.secondaryLink}>
              Mes tournois
            </Link>
          </div>
        </>
      ) : (
        <>
          <p className={styles.tagline}>{APP_TAGLINE}</p>
          <h1 id="accueil-titre" className={styles.heroTitle}>
            Suivez les tournois en direct et pronostiquez chaque match
          </h1>
          <p className={styles.heroText}>
            Arbres, résultats et classements se mettent à jour tout seuls. Créez votre propre
            tournoi ou importez-en un depuis start.gg.
          </p>
          <div className={styles.actions}>
            <Link href="/tournois" className={`${listStyles.secondaryLink} ${listStyles.primary}`}>
              Voir les tournois
            </Link>
            <Link href="/tournois/nouveau" className={listStyles.secondaryLink}>
              Créer un tournoi
            </Link>
          </div>
        </>
      )}
    </section>
  );
}

/** Quelques tournois d'un statut, avec un lien vers la liste complète. */
export function HomeTournaments({
  status,
  title,
  empty,
  more,
  moreHref,
}: {
  status: string;
  title: string;
  empty: string;
  more: string;
  /** La liste complète, déjà filtrée sur ce statut. */
  moreHref: string;
}) {
  const id = useId();
  const list = useTournamentList('/tournaments', status, 3);

  return (
    <section aria-labelledby={id} className={styles.section}>
      <div className={styles.sectionHeading}>
        <h2 id={id} className={styles.sectionTitle}>
          {title}
        </h2>
        {list.items.length > 0 && <Link href={moreHref}>{more}</Link>}
      </div>
      {list.state === 'loading' ? (
        <p className={listStyles.status} role="status">
          Chargement des tournois…
        </p>
      ) : list.state === 'error' ? (
        <p className={listStyles.status}>Impossible de charger les tournois pour le moment.</p>
      ) : list.items.length === 0 ? (
        <p className={listStyles.status}>{empty}</p>
      ) : (
        <ul className={listStyles.grid}>
          {list.items.map((tournament) => (
            <li key={tournament.id}>
              <TournamentCard
                tournament={tournament}
                headingLevel={3}
                href={`/tournois/voir/${tournament.slug}`}
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Les cinq premiers du classement général. */
export function HomeLeaderboard() {
  const loaded = useApi<Leaderboard>('/leaderboards?limit=5', 0);

  return (
    <section aria-labelledby="podium-titre" className={styles.section}>
      <div className={styles.sectionHeading}>
        <h2 id="podium-titre" className={styles.sectionTitle}>
          Meilleurs pronostiqueurs
        </h2>
        <Link href="/classements">Classement complet</Link>
      </div>
      <Async loaded={loaded} what="le classement">
        {({ entries, me }) =>
          entries.length === 0 ? (
            <p className={listStyles.status}>
              Le classement apparaîtra avec les premiers pronostics résolus.
            </p>
          ) : (
            <>
              <ol className={styles.podium}>
                {entries.map((entry) => (
                  <li key={entry.userId} data-me={entry.userId === me?.userId || undefined}>
                    <span className={styles.rank} data-podium={entry.rank <= 3 || undefined}>
                      {ordinal(entry.rank)}
                    </span>
                    <span className={styles.name}>
                      {entry.displayName}
                      {entry.userId === me?.userId && ' (vous)'}
                    </span>
                    <span className="tabular">
                      <strong>{entry.points}</strong> pts
                    </span>
                  </li>
                ))}
              </ol>
              {/* Pas son rang : à égalité, on peut être 5e et pourtant sixième de la liste. */}
              {me && !entries.some((entry) => entry.userId === me.userId) && (
                <p className={styles.myRank}>
                  Votre place : <strong>{ordinal(me.rank)}</strong>, {me.points} pts.
                </p>
              )}
            </>
          )
        }
      </Async>
    </section>
  );
}
