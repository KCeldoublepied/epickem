import styles from './home.module.css';
import { HomeHero, HomeLeaderboard, HomeTournaments } from './home-sections';
import { SiteHeader } from './site-header';
import listStyles from './tournois/tournois.module.css';

/**
 * Accueil : ce qui se joue, ce qui arrive et les meilleurs pronostiqueurs d'abord, pour qui
 * revient ; l'explication en dernier, pour qui découvre.
 */
export default function HomePage() {
  return (
    <div className={listStyles.page}>
      <SiteHeader />
      <main className={listStyles.main}>
        <HomeHero />

        <HomeTournaments
          status="IN_PROGRESS"
          title="En ce moment"
          empty="Aucun tournoi ne se joue en ce moment."
          more="Tous les tournois en cours"
          moreHref="/tournois?statut=en-cours"
        />
        <HomeLeaderboard />
        <HomeTournaments
          status="REGISTRATION"
          title="À venir"
          empty="Aucun tournoi n’est annoncé pour le moment."
          more="Tous les tournois à venir"
          moreHref="/tournois?statut=a-venir"
        />

        <section aria-labelledby="etapes-titre" className={styles.section}>
          <h2 id="etapes-titre" className={styles.sectionTitle}>
            Comment ça marche
          </h2>
          <ol className={styles.steps}>
            <li>
              <strong>Choisissez un tournoi</strong>
              <span>En cours ou à venir, créé ici ou importé de start.gg.</span>
            </li>
            <li>
              <strong>Pronostiquez les matchs</strong>
              <span>Le vainqueur, et le score exact pour un bonus, avant le début du match.</span>
            </li>
            <li>
              <strong>Grimpez au classement</strong>
              <span>
                Chaque bon pronostic rapporte des points, du tournoi au classement général.
              </span>
            </li>
          </ol>
        </section>
      </main>
    </div>
  );
}
