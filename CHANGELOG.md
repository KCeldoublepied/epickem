# Journal des modifications

Toutes les modifications notables du projet sont consignées dans ce fichier.

Le format s'inspire de [Keep a Changelog](https://keepachangelog.com/fr/1.1.0/) et le projet suit le [versionnage sémantique](https://semver.org/lang/fr/). Les règles de mise à jour sont décrites dans [CONTRIBUTING.md](CONTRIBUTING.md#versions-et-tags).

## [Non publié]

### Ajouté

- Application mobile : navigation, liste et fiche des tournois publics connectées à l'API, tests Jest, lancement sur émulateur documenté dans `docs/technique/mobile.md` (#24).
- Journal des décisions d'architecture dans `docs/adr/` (#1).
- Monorepo TypeScript : Turborepo, pnpm, applications web, API, mobile, simulateur et packages partagés (#2).
- Protection de la branche `main` (#7).
- Lancement de toute la plateforme en une commande avec Docker Compose (#8).
- Guide de contribution, code de conduite, licence et journal des modifications (#4, #11).
- Modèle de données v1 avec Prisma 7 et PostgreSQL, documenté dans `docs/technique/modele-donnees.md` (#9).
- Intégration continue GitHub Actions : migrations, lint, types, tests, build et images Docker à chaque PR (#6).
- ESLint (dont accessibilité), Prettier, hooks Git (lint-staged, commitlint) et vérification du formatage en CI (#3).
- Création rapide d'un tournoi (nom, début, fin) puis dashboard de l'organisateur : jeu parmi League of Legends, Counter-Strike 2, Super Smash Bros. Ultimate, Rocket League et Fortnite, réglages propres à chaque jeu, participants et structure en plusieurs phases, chacune avec son format, avec un schéma du déroulement et du nombre de matchs (#14).
- Équipes : création, chef d'équipe, invitation des équipiers par lien, retrait d'un membre et départ.
- Inscriptions aux tournois, en solo ou par équipe via son chef, avec validation par l'organisateur, liste d'attente, check-in et champs personnalisés (#15).
- Duplication d'un tournoi, accès sur invitation par lien, déclaration d'un jeu et de ses statistiques, titulaires et remplaçants, seeding manuel, qualifiés par poule, placement croisé et format par tour.
- Identité visuelle : nom Epickem, logo vectoriel et icônes (web, Android), charte graphique dans `docs/identite/`, couleurs et polices partagées dans `@epickem/shared` avec test des contrastes WCAG (#10).
- Barème des pronostics configurable par tournoi : points du bon vainqueur, bonus du score exact et progression selon le tour, avec le calcul des points dans `@epickem/tournament-engine`, documenté dans `docs/technique/bareme.md` (#19).
- Application mobile : fiche d'un tournoi avec ses matchs en direct, son arbre tour par tour et ses participants, rafraîchis automatiquement pendant le tournoi (#45).
