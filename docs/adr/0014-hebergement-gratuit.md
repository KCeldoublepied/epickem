# ADR-0014 — Hébergement gratuit de la plateforme de démonstration

- **Statut** : Acceptée
- **Date** : 2026-10-20
- **Issue liée** : #1, #25

## Contexte

La plateforme doit être accessible en ligne avec ses données de démonstration et mise à jour automatiquement à chaque merge, sur une offre d'hébergement gratuite au choix (03-B). Elle comprend un front Next.js, une API NestJS avec WebSockets et tâches BullMQ, PostgreSQL et Redis. Le jour de la soutenance, le jury pronostique en direct sur mobile pendant un tournoi simulé (04-A).

Points de vigilance des offres gratuites :

- certains hébergeurs mettent le service **en veille** après une période d'inactivité (réveil de plusieurs dizaines de secondes, connexions WebSocket coupées) ;
- certains Redis managés gratuits limitent le **nombre de commandes par jour**, incompatible avec BullMQ qui interroge Redis en continu (ADR-0006) ;
- les limites des offres évoluent : elles sont à vérifier au moment de la création des comptes ;
- le site (`*.vercel.app`) et l'API (`*.onrender.com`) sont sur deux sites différents : le navigateur n'envoie pas le cookie de session (`SameSite=Lax`) à une API d'un autre site.

## Options envisagées

| Brique          | Option principale                                                     | Alternatives                                                                              |
| --------------- | --------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Web (Next.js)   | **Vercel** (offre Hobby)                                              | Cloudflare Pages, Netlify                                                                 |
| API + WebSocket | **Render** (Web Service gratuit, image Docker)                        | Koyeb, Fly.io, Railway (crédits étudiants)                                                |
| PostgreSQL      | **Neon**                                                              | Supabase, Aiven                                                                           |
| Redis           | **Redis Cloud** (offre gratuite limitée en mémoire, pas en commandes) | Redis dans le même service que l'API ; Upstash **exclu** si quota de commandes journalier |
| Documentation   | **GitHub Pages**                                                      | —                                                                                         |

## Décision

Vercel (web) + Render (API en image Docker) + Neon (PostgreSQL) + Redis Cloud (Redis), documentation sur GitHub Pages. Toutes les URL et clés passent par les secrets GitHub et les variables d'environnement des hébergeurs.

Déploiement (`cd.yml`, ADR-0013) :

- **API** : l'image est construite par GitHub Actions et publiée sur GitHub Container Registry ; le service Render est créé à partir de cette image (et non du dépôt ; l'image est publique pour que Render la télécharge sans identifiant, elle ne contient aucun secret), et le workflow lui demande de déployer la nouvelle version par son _deploy hook_. L'offre gratuite de Render n'a pas de commande avant déploiement : le workflow applique `prisma migrate deploy` sur Neon **avant** de basculer sur la nouvelle image, puis charge les données de démo (le seed peut être relancé sans doublons). Le conteneur relance `migrate deploy` au démarrage, sans effet si tout est déjà appliqué.
- **Web** : Vercel construit le site, déclenché par son _deploy hook_ après la réussite de la CI ; le déploiement automatique de `main` par Vercel est désactivé.
- **Neon** : URL de connexion **directe** (sans pooler), nécessaire aux migrations Prisma.

Accès à l'API :

- **Site web** : le site relaie `/api/*` vers l'API (réécriture Next.js, variable `API_PROXY_TARGET`, et `NEXT_PUBLIC_API_URL=/api`). Le navigateur ne voit qu'un seul site et le cookie de session reste first-party, sans changer ses réglages (`SameSite=Lax`, `httpOnly`, `Secure`).
- **Adresse IP du client** : deux proxys sont devant l'API (Vercel puis Render), donc `TRUST_PROXY_HOPS=2` sur Render, pour que la limite de tentatives de connexion lise la vraie adresse dans `X-Forwarded-For`.
- **Temps réel** : le relais Vercel ne transmet pas les WebSockets ; Socket.io se connectera directement à Render, sans le cookie. **À trancher** dans l'issue du temps réel : jeton de courte durée obtenu via le relais, ou domaine personnalisé.
- **Mobile** : l'application appellera directement l'URL Render, fixée au build de l'APK. Le cookie n'étant pas adapté au mobile, **le mode d'authentification reste à décider** (jeton, par exemple).
- **Redis Cloud** : le compte est créé quand l'API en a besoin (Socket.io multi-instances, BullMQ, ADR-0006).

Mesures pour la démo :

- réveiller l'API avant la soutenance (et/ou une tâche planifiée qui l'interroge régulièrement le jour J) ;
- le client web et mobile se reconnecte et recharge l'état automatiquement après une coupure (ADR-0005) ;
- les tests de charge ne sont **pas** lancés contre l'environnement gratuit, mais en local ou en CI (ADR-0015) ;
- le jury partage le même réseau, donc la même adresse IP publique : relever `AUTH_RATE_LIMIT` sur Render pour la soutenance.

## Conséquences

- **Positives** : coût nul ; chaque brique sur une offre adaptée ; plateforme toujours à jour depuis `main`.
- **Négatives / risques** : quatre comptes à gérer ; latence entre services de fournisseurs différents (choisir des régions européennes proches) ; mises en veille ; le relais ajoute un saut réseau aux appels du site.
- **Limite connue** : une requête envoyée directement à Render (sans passer par Vercel) peut fournir une fausse adresse dans `X-Forwarded-For` et contourner la limite de tentatives par adresse IP. Un domaine personnalisé (site et API sous le même domaine, sans relais) supprimerait cette limite et le relais, et réglerait aussi le cookie pour Socket.io.
- **Validation** : acceptée le 2026-12-10, après un déploiement complet réussi par `cd.yml` (Neon, Render, Vercel ; #25). Redis Cloud reste à créer quand l'API en aura besoin.

## Références

- Sujet : 03-B (CI/CD), 04-A (Soutenance), 04-B (Environnement en ligne).
