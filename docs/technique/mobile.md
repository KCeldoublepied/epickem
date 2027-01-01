# Application mobile : lancer et tester

L'application Android est dans `apps/mobile` (React Native avec Expo, [ADR-0010](../adr/0010-mobile-react-native-expo-android.md)). Elle parle à l'API comme le site web le fait.

## Ce qu'elle contient

- **Liste des tournois publics** (`GET /tournaments`) : chargement page par page, tirer vers le bas pour rafraîchir, états de chargement, liste vide et erreur avec un bouton « Réessayer ».
- **Fiche d'un tournoi** (`GET /tournaments/:slug`) : statut, jeu, date, lieu, participants, organisateur, puis trois onglets (#45) :
  - **Matchs** (`GET /tournaments/:slug/schedule`) : en direct, à venir, derniers résultats ;
  - **Arbre** (`GET /tournaments/:slug/stages` puis `…/stages/:order/matches`) : les matchs d'une phase tour par tour (demi-finales, finale…), une section par poule ou par tableau. Sur un téléphone, cette liste remplace l'arbre dessiné ; c'est aussi la vue alternative accessible demandée par le sujet ;
  - **Participants** (`GET /tournaments/:slug/participants`) : rangés par tête de série.
- **Direct** : pendant un tournoi en cours, matchs et arbre se rafraîchissent toutes les 15 secondes (`LIVE_REFRESH_MS`), en attendant le temps réel par Socket.io (#21). On peut aussi tirer l'écran vers le bas.
- **Navigation** avec React Navigation ; **données** avec TanStack Query, qui met les réponses en cache.
- **Couleurs** de la charte (`@epickem/shared`), en thème sombre ou clair selon le téléphone.
- **Accessibilité** :
  - chaque carte est lue par TalkBack comme un seul bouton, avec un résumé complet ;
  - chaque match est lu en une phrase (« Demi-finales, Alpha bat Delta 2 à 0 ») ; le vainqueur est en gras et marqué ✓, l'état est écrit en toutes lettres, jamais porté par la seule couleur ;
  - les onglets sont annoncés comme tels, avec l'onglet sélectionné ;
  - les zones tactiles font au moins 48 dp ;
  - les messages d'erreur sont annoncés ;
  - la taille du texte suit le réglage du téléphone.

```
apps/mobile/
  App.tsx                 navigation, cache des requêtes, thème
  src/api/client.ts       appels à l'API et gestion des erreurs
  src/config.ts           adresse de l'API
  src/bracket.ts          mise en forme des matchs : tours, sections, résumés lus par TalkBack
  src/screens/            un fichier par écran
  src/screens/tournament/ onglets de la fiche : matchs, arbre, participants
  src/components/         carte de tournoi, ligne de match, onglets, badge de statut, message d'état
  __tests__/              tests Jest + React Native Testing Library
```

## Lancer l'application sur l'émulateur

### Une seule fois : installer l'émulateur

1. Installer [Android Studio](https://developer.android.com/studio).
2. Dans Android Studio : **More Actions › Virtual Device Manager › Create device**. Choisir par exemple un Pixel 8 avec une image système récente, puis terminer.
3. Démarrer l'émulateur avec le bouton ▶.

### À chaque fois

```bash
# 1. Base de données, Redis et API (depuis la racine du dépôt)
docker compose up -d postgres redis api
#    ou, sans Docker pour l'API : pnpm dev

# 2. Application mobile
pnpm dev:mobile
```

Expo affiche un QR code et un menu dans le terminal. **Appuyer sur `a`** : l'application s'installe et s'ouvre dans l'émulateur, dans Expo Go. Chaque modification du code s'affiche aussitôt.

Sur une base neuve, la liste est vide, ce qui est normal : créez et publiez un tournoi depuis le site pour le voir apparaître.

## Mode démo, sans serveur

Pour développer les écrans sans lancer l'API, ou pour une démo sans réseau, mettre dans `apps/mobile/.env` :

```
EXPO_PUBLIC_API_URL=mock
```

puis relancer `pnpm dev:mobile`. L'app affiche alors des tournois fictifs (`src/api/mock.ts`), au même format que l'API : une coupe à 8 équipes avec une demi-finale en direct, une ligue en deux poules et un tournoi aux inscriptions ouvertes. Aucune requête ne part.

## Sur un vrai téléphone Android

1. Installer **Expo Go** depuis le Play Store.
2. Brancher le téléphone sur le même Wi-Fi que l'ordinateur.
3. Copier `apps/mobile/.env.example` en `apps/mobile/.env` et y mettre l'adresse IP de l'ordinateur, par exemple `EXPO_PUBLIC_API_URL=http://192.168.1.42:4000`. Pour la trouver : `ipconfig` sous Windows, `ip addr` sous Linux.
4. `pnpm dev:mobile`, puis scanner le QR code avec Expo Go.

## Adresse de l'API

| Où tourne l'application | Adresse par défaut ou à configurer                                                           |
| ----------------------- | -------------------------------------------------------------------------------------------- |
| Émulateur Android       | `http://10.0.2.2:4000` (par défaut) : `10.0.2.2` est l'ordinateur hôte vu depuis l'émulateur |
| Téléphone sur le Wi-Fi  | `EXPO_PUBLIC_API_URL=http://<IP de l'ordinateur>:4000` dans `apps/mobile/.env`               |
| Sans serveur (démo)     | `EXPO_PUBLIC_API_URL=mock` : données fictives, voir plus haut                                |
| Démo en ligne           | l'adresse HTTPS de l'API déployée (#25)                                                      |

Après un changement de `.env`, relancer `pnpm dev:mobile`.

## Tests

```bash
pnpm --filter @epickem/mobile test        # Jest + React Native Testing Library, sans émulateur
pnpm --filter @epickem/mobile typecheck
```

Les tests remplacent `fetch` par une fonction simulée. Ils vérifient :

- les appels à l'API et la gestion des erreurs ;
- les formats affichés ;
- l'écran de liste : affichage, nom accessible des cartes, navigation, liste vide, erreur et nouvel essai.

Ils tournent en CI avec `pnpm test`, comme ceux des autres paquets.

## En cas de problème

- **« Impossible de joindre le serveur »** :
  - vérifier que l'API répond sur l'ordinateur : `curl http://localhost:4000/health` ;
  - vérifier l'adresse utilisée (tableau ci-dessus) ;
  - sur un téléphone, vérifier que le pare-feu de l'ordinateur laisse passer le port 4000.
- **Expo ne trouve pas l'émulateur** : démarrer l'émulateur avant d'appuyer sur `a`, et vérifier que `adb devices` le liste.
- **Le cache semble bloqué** : `pnpm --filter @epickem/mobile start --clear`.

## Pour la suite

- **Build APK en CI** (#50) : `expo prebuild` génère le dossier `android/`, non versionné, puis Gradle construit l'APK. Un APK de démo devra viser une API en HTTPS.
- **Connexion** : l'API accepte déjà l'en-tête `Authorization: Bearer` prévu pour le mobile ; il restera à stocker le jeton de session de façon sûre (par exemple avec `expo-secure-store`).
- **Écrans** pronostic et classement (#46 à #48), d'après les maquettes ; temps réel avec le client Socket.io partagé (#21), qui remplacera le rafraîchissement toutes les 15 secondes.
- `src/bracket.ts` reprend la logique de `apps/web/app/tournois/voir/[slug]/bracket-model.ts` : elle pourra rejoindre `@epickem/shared` pour n'exister qu'une fois.
