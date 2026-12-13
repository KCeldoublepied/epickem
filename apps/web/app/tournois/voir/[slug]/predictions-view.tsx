'use client';

import Link from 'next/link';
import { type FormEvent, useEffect, useId, useMemo, useState } from 'react';
import {
  type MatchCrowdPredictions,
  type MyPrediction,
  type PredictableMatch,
  type PublicParticipant,
  type TournamentPredictions,
  winsNeeded,
} from '@epickem/shared';

import { ApiRequestError, apiFetch, NETWORK_ERROR } from '../../../api-client';
import formStyles from '../../tournament-form.module.css';
import { formatDateTime, matchSummary } from './bracket-model';
import styles from './predictions.module.css';

const SHOWN = 12;

/**
 * Pronostics match par match (#18) : le vainqueur, et en option le score exact. Ils ferment au
 * début du match, sur l'horloge du serveur ; ensuite, chacun voit ceux des autres.
 */
export function PredictionsView({
  slug,
  data,
  loggedIn,
  onChange,
}: {
  slug: string;
  data: TournamentPredictions;
  /** null tant que la connexion n'est pas connue. */
  loggedIn: boolean | null;
  /** Après un pronostic, ou à l'heure de fermeture d'un match : recharger. */
  onChange: () => void;
}) {
  const participants = useMemo(
    () => new Map(data.participants.map((item) => [item.id, item])),
    [data.participants],
  );
  const canPredict = loggedIn === true && !data.isOrganizer;

  // Fermeture d'un match pendant que la page est ouverte : on recharge à l'heure dite, comptée
  // sur l'horloge du serveur (celle du navigateur peut avancer ou retarder).
  useEffect(() => {
    const offset = Date.parse(data.serverTime) - Date.now();
    const next = Math.min(
      ...data.matches
        .filter((entry) => !entry.locked && entry.locksAt)
        .map((entry) => Date.parse(entry.locksAt as string)),
    );
    if (!Number.isFinite(next)) return;
    const timer = setTimeout(
      onChange,
      Math.min(Math.max(next - offset - Date.now(), 0) + 500, 2 ** 31 - 1),
    );
    return () => clearTimeout(timer);
  }, [data, onChange]);

  const open = data.matches
    .filter((entry) => !entry.locked)
    .sort((a, b) => (a.locksAt ?? '9').localeCompare(b.locksAt ?? '9'));
  const waiting = data.matches.filter(
    (entry) =>
      entry.locked && entry.match.status !== 'COMPLETED' && entry.match.status !== 'CANCELLED',
  );
  // Derniers joués d'abord.
  const done = data.matches.filter((entry) => entry.match.status === 'COMPLETED').reverse();
  const back = `/connexion?retour=${encodeURIComponent(`/tournois/voir/${slug}`)}`;

  return (
    <div className={styles.view}>
      <p className={styles.intro}>
        Choisissez le vainqueur de chaque match, et si vous le voulez son score exact. Vous pouvez
        changer d’avis jusqu’au début du match : les pronostics ferment alors, et chacun voit ceux
        des autres.
      </p>
      {loggedIn === false && (
        <p className={styles.notice}>
          <Link href={back}>Connectez-vous</Link> pour pronostiquer. La répartition du public reste
          visible sans compte.
        </p>
      )}
      {data.isOrganizer && (
        <p className={styles.notice}>
          Vous organisez ce tournoi : vous en saisissez les résultats, vous ne pouvez donc pas
          pronostiquer ses matchs.
        </p>
      )}

      <Section
        id="ouverts"
        title="À pronostiquer"
        entries={open}
        empty="Aucun match ouvert pour l’instant : les prochains s’ouvrent dès que leurs participants sont connus."
        render={(entry) => (
          <OpenMatch
            key={entry.matchId}
            entry={entry}
            participants={participants}
            canPredict={canPredict}
            onChange={onChange}
          />
        )}
      />
      <Section
        id="en-cours"
        title="En cours"
        entries={waiting}
        empty="Aucun match en cours."
        render={(entry) => (
          <ClosedMatch
            key={entry.matchId}
            slug={slug}
            entry={entry}
            participants={participants}
            loggedIn={loggedIn === true}
          />
        )}
      />
      <Section
        id="termines"
        title="Terminés"
        entries={done}
        empty="Aucun match terminé pour l’instant."
        render={(entry) => (
          <ClosedMatch
            key={entry.matchId}
            slug={slug}
            entry={entry}
            participants={participants}
            loggedIn={loggedIn === true}
          />
        )}
      />
    </div>
  );
}

function Section({
  id,
  title,
  entries,
  empty,
  render,
}: {
  id: string;
  title: string;
  entries: PredictableMatch[];
  empty: string;
  render: (entry: PredictableMatch) => React.ReactNode;
}) {
  const [shown, setShown] = useState(SHOWN);
  return (
    <section aria-labelledby={`pronostics-${id}`}>
      <h3 id={`pronostics-${id}`} className={styles.sectionTitle}>
        {title} <span className={`${styles.count} tabular`}>{entries.length}</span>
      </h3>
      {entries.length === 0 ? (
        <p className={styles.empty}>{empty}</p>
      ) : (
        <>
          <ul className={styles.cards}>{entries.slice(0, shown).map(render)}</ul>
          {entries.length > shown && (
            <button
              type="button"
              className={formStyles.secondary}
              onClick={() => setShown(shown + SHOWN)}
            >
              Afficher {Math.min(SHOWN, entries.length - shown)} matchs de plus
            </button>
          )}
        </>
      )}
    </section>
  );
}

/** Contexte d'un match : phase, tour, et quand ses pronostics ferment. */
function MatchHeading({ entry }: { entry: PredictableMatch }) {
  const { match } = entry;
  return (
    <p className={styles.context}>
      <span>
        {match.stage.name} · {entry.label}
        {match.bestOf > 1 && ` · BO${match.bestOf}`}
      </span>
      <span>
        {entry.locked
          ? match.status === 'LIVE'
            ? 'En cours · pronostics fermés'
            : match.status === 'COMPLETED'
              ? 'Terminé'
              : 'Pronostics fermés'
          : entry.locksAt
            ? `Ferme le ${formatDateTime(entry.locksAt)}`
            : 'Ferme au lancement du match'}
      </span>
    </p>
  );
}

function OpenMatch({
  entry,
  participants,
  canPredict,
  onChange,
}: {
  entry: PredictableMatch;
  participants: ReadonlyMap<string, PublicParticipant>;
  canPredict: boolean;
  onChange: () => void;
}) {
  const id = useId();
  const { match, mine } = entry;
  const [winnerId, setWinnerId] = useState<string | null>(mine?.winnerId ?? null);
  const [loserScore, setLoserScore] = useState<number | null>(mine?.loserScore ?? null);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const players = match.slots.flatMap((slot) => slot.participantId ?? []);
  const name = (participantId: string) => participants.get(participantId)?.displayName ?? 'Inconnu';
  const needed = winsNeeded(match.bestOf);
  // Score exact : en duel seulement, et s'il y a plus d'une manche à jouer.
  const withScore = players.length === 2 && match.bestOf > 1;
  const changed =
    winnerId !== (mine?.winnerId ?? null) || loserScore !== (mine?.loserScore ?? null);

  async function send(method: 'PUT' | 'DELETE') {
    setPending(true);
    setMessage(null);
    try {
      await apiFetch(`/matches/${match.id}/prediction`, {
        method,
        ...(method === 'PUT' && { body: JSON.stringify({ winnerId, loserScore }) }),
      });
      setMessage({
        text:
          method === 'DELETE'
            ? 'Pronostic retiré.'
            : `Pronostic enregistré : ${describe(name, { winnerId: winnerId as string, loserScore }, needed)}.`,
        error: false,
      });
      onChange();
    } catch (cause) {
      setMessage({
        text:
          cause instanceof ApiRequestError
            ? (cause.body?.issues?.[0]?.message ?? cause.message)
            : NETWORK_ERROR,
        error: true,
      });
      // Match fermé entre-temps : l'affichage se met à jour.
      if (cause instanceof ApiRequestError && cause.status === 409) onChange();
    } finally {
      setPending(false);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!winnerId) {
      setMessage({ text: 'Choisissez le vainqueur.', error: true });
      return;
    }
    void send('PUT');
  }

  const versus = players.map(name).join(' contre ');
  return (
    <li className={styles.card}>
      <MatchHeading entry={entry} />
      <form onSubmit={submit} noValidate aria-label={`Pronostic : ${versus}`}>
        <fieldset className={styles.fieldset} disabled={pending || !canPredict}>
          <legend className={styles.legend}>Qui gagne ?</legend>
          <div className={styles.choices}>
            {players.map((participantId) => (
              <label key={participantId} className={styles.choice}>
                <input
                  type="radio"
                  name={`${id}-vainqueur`}
                  value={participantId}
                  checked={winnerId === participantId}
                  onChange={() => setWinnerId(participantId)}
                />
                <span className={styles.choiceName}>{name(participantId)}</span>
                <span className={styles.srOnly}>, </span>
                <CrowdShare crowd={entry.crowd} participantId={participantId} />
              </label>
            ))}
          </div>
          {withScore && (
            <div className={styles.score}>
              <label htmlFor={`${id}-score`}>Score exact (facultatif)</label>
              <select
                id={`${id}-score`}
                className={formStyles.input}
                value={loserScore ?? ''}
                onChange={(event) =>
                  setLoserScore(event.target.value === '' ? null : Number(event.target.value))
                }
              >
                <option value="">Sans score exact</option>
                {Array.from({ length: needed }, (_, score) => (
                  <option key={score} value={score}>
                    {winnerId ? `${name(winnerId)} gagne ` : ''}
                    {needed} – {score}
                  </option>
                ))}
              </select>
            </div>
          )}
          {canPredict && (
            <div className={styles.actions}>
              <button type="submit" className={formStyles.submit} disabled={!changed || !winnerId}>
                {pending
                  ? 'Enregistrement…'
                  : mine
                    ? 'Modifier mon pronostic'
                    : 'Valider mon pronostic'}
              </button>
              {mine && (
                <button
                  type="button"
                  className={formStyles.secondary}
                  onClick={() => void send('DELETE')}
                >
                  Retirer
                </button>
              )}
            </div>
          )}
        </fieldset>
        <p role="status" className={message?.error ? styles.error : styles.saved}>
          {message?.text ??
            (mine && !changed ? `Votre pronostic : ${describe(name, mine, needed)}.` : '')}
        </p>
      </form>
      <CrowdTotal crowd={entry.crowd} />
    </li>
  );
}

function ClosedMatch({
  slug,
  entry,
  participants,
  loggedIn,
}: {
  slug: string;
  entry: PredictableMatch;
  participants: ReadonlyMap<string, PublicParticipant>;
  loggedIn: boolean;
}) {
  const { match, mine } = entry;
  const players = match.slots.flatMap((slot) => slot.participantId ?? []);
  const name = (participantId: string) => participants.get(participantId)?.displayName ?? 'Inconnu';
  const needed = winsNeeded(match.bestOf);

  return (
    <li className={styles.card}>
      <MatchHeading entry={entry} />
      <p className={styles.versus}>
        {match.status === 'COMPLETED'
          ? matchSummary(match, participants)
          : players.map(name).join(' contre ')}
      </p>
      {loggedIn && (
        <p className={styles.mine}>
          {mine ? (
            <>
              Votre pronostic : {describe(name, mine, needed)}. <Outcome mine={mine} />
            </>
          ) : (
            'Vous n’avez pas pronostiqué ce match.'
          )}
        </p>
      )}
      <ul className={styles.bars} aria-label="Répartition du public">
        {players.map((participantId) => (
          <li key={participantId}>
            <span>{name(participantId)}</span>
            <CrowdShare crowd={entry.crowd} participantId={participantId} bar />
          </li>
        ))}
      </ul>
      <CrowdTotal crowd={entry.crowd} />
      {entry.crowd.total > 0 && (
        <OthersPredictions slug={slug} entry={entry} name={name} needed={needed} />
      )}
    </li>
  );
}

/** Pronostics des autres, chargés à l'ouverture : ils ne sont publics qu'une fois le match fermé. */
function OthersPredictions({
  slug,
  entry,
  name,
  needed,
}: {
  slug: string;
  entry: PredictableMatch;
  name: (participantId: string) => string;
  needed: number;
}) {
  const [loaded, setLoaded] = useState<MatchCrowdPredictions | string | null>(null);

  function load() {
    if (loaded !== null) return;
    apiFetch<MatchCrowdPredictions>(
      `/tournaments/${encodeURIComponent(slug)}/matches/${entry.matchId}/predictions`,
    ).then(setLoaded, (cause: unknown) =>
      setLoaded(cause instanceof ApiRequestError ? cause.message : NETWORK_ERROR),
    );
  }

  return (
    <details className={styles.others} onToggle={(event) => event.currentTarget.open && load()}>
      <summary>Voir les pronostics des autres</summary>
      {loaded === null ? (
        <p role="status">Chargement…</p>
      ) : typeof loaded === 'string' ? (
        <p role="alert" className={styles.error}>
          {loaded}
        </p>
      ) : (
        <>
          <ul className={styles.othersList}>
            {loaded.entries.map((other) => (
              <li key={other.username}>
                <strong>{other.displayName}</strong> : {describe(name, other, needed)}
                {other.status !== 'PENDING' && (
                  <>
                    {' '}
                    <Outcome mine={{ ...other, points: null }} />
                  </>
                )}
              </li>
            ))}
          </ul>
          {loaded.total > loaded.entries.length && (
            <p className={styles.empty}>Et {loaded.total - loaded.entries.length} autres.</p>
          )}
        </>
      )}
    </details>
  );
}

/** Part du public qui voit ce participant gagner : en texte, la barre n'en est que l'illustration. */
function CrowdShare({
  crowd,
  participantId,
  bar = false,
}: {
  crowd: PredictableMatch['crowd'];
  participantId: string;
  bar?: boolean;
}) {
  const count = crowd.picks[participantId] ?? 0;
  const share = crowd.total === 0 ? 0 : Math.round((count / crowd.total) * 100);
  return (
    <span className={styles.share}>
      <span className="tabular">
        {share} %<span className={styles.srOnly}> du public ({count})</span>
      </span>
      {bar && (
        <span className={styles.bar} aria-hidden="true">
          <span style={{ width: `${share}%` }} />
        </span>
      )}
    </span>
  );
}

function CrowdTotal({ crowd }: { crowd: PredictableMatch['crowd'] }) {
  return (
    <p className={styles.total}>
      {crowd.total === 0
        ? 'Aucun pronostic pour l’instant.'
        : `${crowd.total} pronostic${crowd.total > 1 ? 's' : ''}.`}
    </p>
  );
}

const OUTCOMES: Record<MyPrediction['status'], string> = {
  PENDING: 'En attente du résultat',
  CORRECT: 'Gagné',
  PARTIAL: 'Bon vainqueur, mauvais score',
  WRONG: 'Perdu',
  VOID: 'Annulé',
};

/** Résultat du pronostic, en toutes lettres : jamais porté par la seule couleur. */
function Outcome({ mine }: { mine: Pick<MyPrediction, 'status' | 'points' | 'loserScore'> }) {
  const label =
    mine.status === 'CORRECT' && mine.loserScore !== null ? 'Score exact' : OUTCOMES[mine.status];
  return (
    <span className={styles.outcome} data-status={mine.status}>
      {label}
      {mine.points !== null && ` · ${mine.points} pt${mine.points > 1 ? 's' : ''}`}
    </span>
  );
}

/** « Karmine Corp, 2 – 1 », ou « Karmine Corp » sans score exact. */
function describe(
  name: (participantId: string) => string,
  { winnerId, loserScore }: { winnerId: string; loserScore: number | null },
  needed: number,
): string {
  return loserScore === null ? name(winnerId) : `${name(winnerId)}, ${needed} – ${loserScore}`;
}
