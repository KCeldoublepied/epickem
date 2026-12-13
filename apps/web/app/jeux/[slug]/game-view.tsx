'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { type GameDetail, STAT_SCOPE_LABELS, STAT_TYPE_LABELS } from '@epickem/shared';

import { ApiRequestError, apiFetch, NETWORK_ERROR } from '../../api-client';
import styles from '../../tournois/tournament-form.module.css';
import { Async, useApi } from '../../use-api';
import { CreateGameForm } from '../nouveau/create-game-form';

/** Un jeu, ses statistiques et leurs listes ; son auteur le modifie ou le supprime ici. */
export function GameView({ slug }: { slug: string }) {
  const router = useRouter();
  const [version, setVersion] = useState(0);
  const [editing, setEditing] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [alert, setAlert] = useState<string | null>(null);
  const loaded = useApi<GameDetail>(`/games/${encodeURIComponent(slug)}`, version);

  async function remove(game: GameDetail) {
    if (!window.confirm(`Supprimer « ${game.name} » et ses statistiques ?`)) return;
    try {
      await apiFetch<void>(`/games/${game.id}`, { method: 'DELETE' });
      router.push('/jeux');
    } catch (cause) {
      setAlert(cause instanceof ApiRequestError ? cause.message : NETWORK_ERROR);
    }
  }

  return (
    <>
      <p className={styles.breadcrumb}>
        <Link href="/jeux">Jeux</Link>
      </p>
      <Async loaded={loaded} what="le jeu">
        {(game) => (
          <>
            <h1 className={styles.title}>{editing ? `Modifier ${game.name}` : game.name}</h1>
            <div role="status">{notice && <p className={styles.success}>{notice}</p>}</div>
            <div role="alert">
              {alert && (
                <div className={styles.alert}>
                  <p>{alert}</p>
                </div>
              )}
            </div>
            {editing ? (
              <>
                <p className={styles.hint}>
                  Retirer une statistique efface les valeurs déjà relevées pour elle.
                </p>
                <CreateGameForm
                  game={game}
                  onSaved={(saved) => {
                    setEditing(false);
                    setNotice('Modifications enregistrées.');
                    if (saved.slug === game.slug) setVersion((value) => value + 1);
                    else router.replace(`/jeux/${saved.slug}`);
                  }}
                />
                <div>
                  <button
                    type="button"
                    className={styles.secondary}
                    onClick={() => setEditing(false)}
                  >
                    Annuler
                  </button>
                </div>
              </>
            ) : (
              <GameStats
                game={game}
                onEdit={() => {
                  setNotice(null);
                  setEditing(true);
                }}
                onRemove={() => void remove(game)}
              />
            )}
          </>
        )}
      </Async>
    </>
  );
}

function GameStats({
  game,
  onEdit,
  onRemove,
}: {
  game: GameDetail;
  onEdit: () => void;
  onRemove: () => void;
}) {
  return (
    <>
      <p>
        {game.tournamentCount === 0
          ? 'Aucun tournoi ne se joue encore sur ce jeu.'
          : `${game.tournamentCount} tournoi${game.tournamentCount > 1 ? 's' : ''} sur ce jeu.`}
      </p>
      <h2>Statistiques relevées à chaque manche</h2>
      {game.stats.length === 0 ? (
        <p>Aucune statistique : seuls les scores sont relevés.</p>
      ) : (
        <ul className={styles.gameList}>
          {game.stats.map((stat) => (
            <li key={stat.id}>
              <strong>{stat.label}</strong> · {STAT_TYPE_LABELS[stat.type]} ·{' '}
              {STAT_SCOPE_LABELS[stat.scope].toLowerCase()}
              {stat.options.length > 0 && (
                <p className={styles.hint}>
                  {stat.options.length} valeur{stat.options.length > 1 ? 's' : ''} :{' '}
                  {stat.options.join(', ')}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
      {game.canEdit && (
        <div className={styles.actions}>
          <button type="button" className={styles.submit} onClick={onEdit}>
            Modifier le jeu
          </button>
          <button
            type="button"
            className={styles.secondary}
            disabled={game.tournamentCount > 0}
            aria-describedby={game.tournamentCount > 0 ? 'suppression-impossible' : undefined}
            onClick={onRemove}
          >
            Supprimer le jeu
          </button>
          {game.tournamentCount > 0 && (
            <p id="suppression-impossible" className={styles.hint}>
              Un jeu utilisé par des tournois ne se supprime pas.
            </p>
          )}
        </div>
      )}
    </>
  );
}
