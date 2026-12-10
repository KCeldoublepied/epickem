# Classements et temps réel

Classements des pronostiqueurs (#20) et diffusion en direct (#21), selon l'[ADR-0005](../adr/0005-temps-reel-socketio.md) et le [modèle de données](modele-donnees.md#pointsentry--table-points_entries).

## Classements

Un classement est la **somme des points actifs** (`PointsEntry` dont `supersededAt` est vide) de chaque compte. Il est calculé à la lecture et jamais stocké : un point ajouté ou corrigé se voit à la requête suivante.

| Route                                | Classement                                           |
| ------------------------------------ | ---------------------------------------------------- |
| `GET /tournaments/:slug/leaderboard` | d'un tournoi, avec la même règle d'accès que sa page |
| `GET /leaderboards`                  | général : tournois **publics et publiés** seulement  |
| `GET /leaderboards?season=<id>`      | d'une saison : mêmes tournois, limités à la saison   |
| `GET /seasons`                       | saisons disponibles                                  |

- Paramètres : `limit` (1 à 100, 50 par défaut) et `offset`.
- Réponse : `entries` (rang, compte, points), `total` et `me`, la place du compte connecté (`null` sinon).
- À égalité de points, le rang est partagé (1, 2, 2, 4) ; l'ordre d'affichage suit alors le nom.
- Un tournoi privé ou non répertorié n'a que son propre classement : sinon, il suffirait d'en organiser un en petit comité pour monter au général.

**Écrire des points (#19)** : créer une `PointsEntry` par point gagné ; pour corriger, renseigner `supersededAt` sur l'ancienne entrée et en créer une nouvelle (ADR-0009). Rien d'autre à faire pour les classements.

## Temps réel

Socket.io, sur le même serveur HTTP que l'API. Le socket ne transporte **que des signaux** : le client recharge ensuite ce qu'il affiche par l'API REST, qui reste la seule source de vérité et applique les règles d'accès. Noms et types des messages : `LIVE_EVENTS` dans `@epickem/shared`.

| Message               | Sens             | Effet                                                               |
| --------------------- | ---------------- | ------------------------------------------------------------------- |
| `tournament.watch`    | client → serveur | suit un tournoi (slug) ; refusé s'il n'est pas visible par son lien |
| `leaderboards.watch`  | client → serveur | suit les classements généraux et de saison                          |
| `bracket.updated`     | serveur → client | résultats, arbre ou planning du tournoi modifiés                    |
| `leaderboard.updated` | serveur → client | points modifiés : classement du tournoi, de sa saison et général    |

**Prévenir les spectateurs (#17, #19)** : injecter `LiveGateway` (module `LiveModule`) et appeler, **après** la validation de la transaction :

```ts
this.live.bracketUpdated(tournamentId); // un résultat saisi ou synchronisé
this.live.leaderboardUpdated(tournamentId); // des points attribués ou corrigés
```

L'import start.gg et la saisie des résultats le font déjà.

## Lancement et résultats (#17)

| Route                                           | Effet                                                                   |
| ----------------------------------------------- | ----------------------------------------------------------------------- |
| `POST /tournaments/:id/start`                   | clôt les inscriptions et génère l'arbre de la première phase            |
| `PUT /tournaments/:id/matches/:matchId/result`  | `{ "scores": [2, 1] }` : manches gagnées par la place 1 puis la place 2 |
| `GET /me/tournaments/:id/stages/:order/matches` | matchs d'une phase pour l'organisateur, même d'un tournoi privé         |

- Réservé à l'organisateur ; le tournoi est verrouillé pendant chaque écriture.
- Lancement : élimination simple (#16) ou double (#27), ou poules (#28), avec les participants confirmés. Les exempts sont qualifiés d'office (match terminé, absent des « derniers résultats »), y compris dans le tableau perdant. Les poules sont remplies en serpentin d'après le seeding ; chacun y rencontre tous les autres (méthode du cercle), autant de fois que de manches réglées.
- Ronde suisse (#29) : seule la ronde 1 est tirée au lancement (première moitié contre seconde). La suivante se tire par `POST /tournaments/:id/next-round` quand la ronde est finie : par points, sans revoir un adversaire, l'exempt (nombre impair) étant le moins bien classé jamais exempté ; l'exemption compte comme une victoire. Tant que la ronde suivante n'est pas tirée, les résultats se corrigent. La dernière ronde jouée termine la phase.
- Classement d'une phase en table : barème et départage réglés par l'organisateur (`tableRules`, `@epickem/shared`), appliqués par `tableStandings` : confrontation directe, différence de manches ou Buchholz.
- Résultat : le vainqueur atteint la majorité du format (2 en BO3). Il passe au match suivant, à la place enregistrée sur le match (`winnerNextSlot`, `loserNextSlot`) ; le perdant va en petite finale ou dans le tableau perdant. Face à un exempt, un participant passe d'office (`place`). Le dernier match joué termine la phase et le tournoi.
- Grande finale (double élimination) : si le finaliste du tableau perdant la gagne, la revanche se joue ; sinon elle est annulée (`CANCELLED`) et ne compte pas dans l'avancement.
- Correction : possible tant que le match suivant n'est pas joué ; au-delà, c'est le recalcul en cascade (#40).
- **Pronostics** : le statut de ceux du match (`CORRECT`, `PARTIAL`, `WRONG`) est réévalué à chaque saisie, dans la même transaction (`resolvePredictions`, `apps/api/src/matches/matches.service.ts`). **Le barème (#19)** y ajoute le calcul des points (`pointsAwarded`, `PointsEntry`) puis appelle `leaderboardUpdated`.

### Côté web

- `useLive` (`apps/web/app/live.ts`) s'abonne, se réabonne après une reconnexion et demande alors un rechargement complet : des signaux ont pu être manqués pendant la coupure.
- En ligne, l'API passe par le relais `/api` du site, qui ne transmet pas les WebSocket : Socket.io se replie sur le long-polling, sans réglage.
- Annonces aux lecteurs d'écran (`LiveBar`) : région `role="status"` (polie), première annonce immédiate puis regroupement toutes les 10 secondes, désactivables par une case à cocher. Le texte des annonces vient de `scheduleAnnouncements` (`@epickem/shared`), réutilisable sur mobile.

### Limites connues

- Une seule instance d'API : pas d'adaptateur Redis pour Socket.io. Le brancher (`@socket.io/redis-adapter`) avant d'en démarrer plusieurs.
- Au repos, une page suivie n'interroge pas l'API : seul le socket reste ouvert. À chaque signal, chaque client recharge ce qu'il affiche (4 requêtes environ), après un délai tiré au hasard sur 2 secondes pour étaler les requêtes de tous les spectateurs ; les signaux reçus pendant ce délai ne déclenchent qu'un rechargement. Au-delà de quelques centaines de spectateurs, mettre ces routes publiques en cache (Redis) si les tests de charge (#53) le montrent.
- Aucune route ne crée encore de saison : les tournois y sont rattachés en base (`seasonId`).
