# Barème des pronostics

Chaque pronostic de match rapporte des points selon le barème du tournoi (#19). Le barème est réglé par l'organisateur et stocké dans `Tournament.scoring` ; tant qu'il n'a rien changé, la colonne vaut `{}` et le barème par défaut s'applique.

## Le barème

| Réglage           | Défaut   | Rôle                                                            |
| ----------------- | -------- | --------------------------------------------------------------- |
| `winnerPoints`    | 10       | Points pour le bon vainqueur, au premier tour (de 1 à 1000)     |
| `exactScoreBonus` | 5        | Points en plus si le score exact est aussi le bon (de 0 à 1000) |
| `progression`     | `LINEAR` | Comment les points augmentent d'un tour à l'autre               |

| Progression | Multiplicateur par tour | Intérêt                                                |
| ----------- | ----------------------- | ------------------------------------------------------ |
| `FLAT`      | ×1, ×1, ×1, ×1…         | Tous les matchs se valent                              |
| `LINEAR`    | ×1, ×2, ×3, ×4…         | La finale compte plus, sans écraser le reste           |
| `DOUBLING`  | ×1, ×2, ×4, ×8…         | Tout se joue sur les derniers tours : suspense garanti |

**Points = (points du vainqueur + bonus) × multiplicateur du tour.**

## Résolution d'un pronostic

| Situation                                              | Statut    | Points                     |
| ------------------------------------------------------ | --------- | -------------------------- |
| Bon vainqueur et score exact                           | `CORRECT` | (vainqueur + bonus) × tour |
| Bon vainqueur, sans score pronostiqué ou score inconnu | `CORRECT` | vainqueur × tour           |
| Bon vainqueur, mauvais score                           | `PARTIAL` | vainqueur × tour           |
| Mauvais vainqueur                                      | `WRONG`   | 0                          |
| Match annulé, ou vainqueur pronostiqué disparu         | `VOID`    | 0                          |

Exemple avec le barème par défaut, pour un match gagné 2-1 par A :

| Pronostic     | 1er tour | Demi-finale (tour 3) | Finale (tour 4) |
| ------------- | -------- | -------------------- | --------------- |
| A, 2-1        | 15       | 45                   | 60              |
| A, 2-0        | 10       | 30                   | 40              |
| A, sans score | 10       | 30                   | 40              |
| B             | 0        | 0                    | 0               |

## Dans le code

- `scoringSchema` (`@epickem/shared`) valide le barème et complète les champs absents : `scoringSchema.parse(tournament.scoring)`.
- `scorePrediction(barème, pronostic, résultat, tour)` (`@epickem/tournament-engine`) renvoie le statut, le total et son détail. C'est une fonction pure : l'API l'appelle quand un résultat est saisi (#17), puis enregistre `Prediction.status`, `Prediction.pointsAwarded` et une `PointsEntry` (#20).
- `maxPredictionPoints(barème, tour)` donne ce qu'un match « vaut » au plus, pour l'afficher à côté du formulaire de pronostic (#18).
- Le tour est `Match.round`. En poules et en ronde suisse, où tous les tours se valent, l'API passe 1.

Les tests sont dans `packages/shared/test/scoring.test.mjs` et `packages/tournament-engine/test/scoring.test.mjs`.
