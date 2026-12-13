# Pronostics match par match (#18)

Un spectateur connecté choisit le vainqueur d'un match et, s'il le veut, son score exact. Il peut
changer d'avis ou retirer son pronostic jusqu'à la fermeture du match. Ensuite, il voit ceux des
autres.

## Quand un match ferme

La règle est écrite une seule fois, dans `isPredictionLocked` (`packages/shared/src/prediction.ts`),
et sert à l'API comme à l'affichage. Un match est fermé dans trois cas :

- il n'est plus programmé : lancé par l'organisateur (« Lancer le match »), joué ou annulé ;
- son heure de fermeture (`predictionsLockAt`) est passée ;
- à défaut d'heure de fermeture, son heure prévue (`scheduledAt`) est passée.

L'heure est toujours celle du **serveur**. La page reçoit `serverTime` et recharge à l'heure de
fermeture, corrigée de l'écart avec l'horloge du navigateur.

Un match sans heure prévue ferme à son lancement, ou au plus tard à la saisie de son résultat.

## Qui peut pronostiquer

Tout compte connecté peut pronostiquer, joueurs compris (02-B), sur un tournoi publié, public ou
non répertorié. Un tournoi importé est concerné aussi : on y pronostique comme sur un tournoi
interne. Plusieurs cas sont exclus :

- L'**organisateur** ne pronostique pas son propre tournoi : il en saisit les résultats (403).
- Un tournoi privé ou en brouillon répond « introuvable » (404), comme ses pages.
- Une phase en mode `BRACKET` se pronostique en arbre complet (#37), pas match par match (409).
- Un match dont un participant est encore inconnu, ou un exempt, n'est pas pronostiquable (409).

## Score exact

Le vainqueur gagne toujours le nombre de manches du format (2 en BO3). Le score exact se résume
donc aux manches du perdant (`loserScore`), forcément inférieures. Il est stocké sous la forme que
lit la résolution (`predictionOutcome`) : `{ "<vainqueur>": 2, "<perdant>": 1 }`.

En FFA, le pronostic porte sur le vainqueur de la partie seulement, sans score.

## Concurrence

L'écriture d'un pronostic verrouille la ligne du match (`SELECT … FOR UPDATE`), vérifie la
fermeture, puis écrit, dans une seule transaction. Le lancement d'un match et la saisie d'un
résultat modifient cette même ligne : ils passent donc avant ou après le pronostic, jamais pendant.

- Un pronostic qui arrive après le lancement est refusé (409).
- Un pronostic enregistré juste avant est pris en compte par la résolution du résultat.

Le lancement verrouille le match **avant** de dater `startedAt`. Ainsi, aucun pronostic accepté ne
porte une date postérieure au lancement.

## API

| Route                                                 | Accès        | Rôle                                                                         |
| ----------------------------------------------------- | ------------ | ---------------------------------------------------------------------------- |
| `GET /tournaments/:slug/predictions`                  | public       | Matchs pronostiquables, répartition du public, et ses pronostics si connecté |
| `PUT /matches/:matchId/prediction`                    | connecté     | Crée ou remplace son pronostic : `{ winnerId, loserScore? }`                 |
| `DELETE /matches/:matchId/prediction`                 | connecté     | Retire son pronostic                                                         |
| `GET /tournaments/:slug/matches/:matchId/predictions` | public       | Pronostics des autres, **après la fermeture** seulement (409 avant)          |
| `POST /tournaments/:id/matches/:matchId/start`        | organisateur | Lance le match : il passe en cours, ses pronostics ferment                   |

Une fois le résultat saisi, chaque pronostic reçoit un statut :

- `CORRECT` : bon vainqueur, et bon score s'il en avait donné un ;
- `PARTIAL` : bon vainqueur, mauvais score ;
- `WRONG` : mauvais vainqueur.

Les points qui en découlent relèvent du barème (#19).

## Ce qui reste

- Les **amis** (02-E) : après la fermeture, on voit aujourd'hui les pronostics de tous les
  spectateurs. Les groupes privés (#43) restreindront cette liste à ses amis.
- La répartition du public se met à jour au rechargement et à chaque signal du direct. Elle n'est
  pas encore diffusée à chaque nouveau pronostic, ce qui éviterait une avalanche de messages
  pendant un match très suivi.
- L'application mobile (#46).
