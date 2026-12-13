'use client';

import { type FormEvent, useId, useMemo, useRef, useState } from 'react';
import {
  groupName,
  type PublicMatch,
  type PublicParticipant,
  type StageFormat,
  type StageMatches,
  winsNeeded,
} from '@epickem/shared';

import { ApiRequestError, apiFetch, NETWORK_ERROR } from '../../api-client';
import formStyles from '../../tournois/tournament-form.module.css';
import { bracketSections, matchSummary, slotName } from '../../tournois/voir/[slug]/bracket-model';
import { Async, useApi } from '../../use-api';
import styles from './dashboard.module.css';

/**
 * Saisie des résultats par l'organisateur (#17), tour par tour. Chaque résultat fait avancer le
 * vainqueur ; les spectateurs le voient aussitôt sur la page publique (#21).
 */
export function ResultsSection({
  tournamentId,
  format,
  onResult,
}: {
  tournamentId: string;
  format: StageFormat;
  /** Après chaque résultat : le tournoi a pu se terminer. */
  onResult: () => void;
}) {
  const [version, setVersion] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const loaded = useApi<StageMatches>(`/me/tournaments/${tournamentId}/stages/1/matches`, version);

  return (
    <section className={styles.panel} aria-labelledby="resultats-titre">
      <h2 id="resultats-titre">Matchs et résultats</h2>
      <p className={formStyles.hint}>
        Indiquez les manches gagnées par chacun : le vainqueur passe au tour suivant et les
        spectateurs le voient aussitôt. Un résultat se corrige tant que le match suivant n’est pas
        joué.
      </p>
      <div role="status">{notice && <p className={formStyles.success}>{notice}</p>}</div>
      <Async loaded={loaded} what="les matchs">
        {({ matches, participants }) => (
          <Rounds
            tournamentId={tournamentId}
            format={format}
            matches={matches}
            participants={participants}
            onSaved={(summary) => {
              setNotice(`Résultat enregistré : ${summary}.`);
              setVersion((value) => value + 1);
              onResult();
            }}
          />
        )}
      </Async>
    </section>
  );
}

function Rounds({
  tournamentId,
  format,
  matches,
  participants,
  onSaved,
}: {
  tournamentId: string;
  format: StageFormat;
  matches: PublicMatch[];
  participants: PublicParticipant[];
  onSaved: (summary: string) => void;
}) {
  const byId = useMemo(
    () => new Map(participants.map((participant) => [participant.id, participant])),
    [participants],
  );
  // Dans l'ordre où ils se jouent : en double élimination, la grande finale après le tableau
  // perdant (l'arbre graphique, lui, la place au bout du tableau gagnant).
  const rounds = useMemo(
    () =>
      bracketSections(format, matches)
        .flatMap((section) => section.rounds.map((round) => ({ section, round })))
        .sort(
          (a, b) =>
            Number(a.round.key.startsWith('GRAND_FINAL')) -
            Number(b.round.key.startsWith('GRAND_FINAL')),
        ),
    [format, matches],
  );

  return rounds.map(({ section, round }) => (
    <div key={`${section.key}-${round.key}`} className={styles.round}>
      <h3>{round.label}</h3>
      <ul className={styles.entries}>
        {round.matches.map((match) => (
          <li key={match.id} className={styles.entry}>
            {match.groupLabel && (
              <p className={styles.matchContext}>{groupName(format, match.groupLabel)}</p>
            )}
            <MatchResult
              tournamentId={tournamentId}
              format={format}
              match={match}
              participants={byId}
              onSaved={onSaved}
            />
          </li>
        ))}
      </ul>
    </div>
  ));
}

/** Match à saisir : ses adversaires sont connus et il n'est pas encore joué (lancé ou non). */
export const isReady = (match: PublicMatch) =>
  (match.status === 'SCHEDULED' || match.status === 'LIVE') &&
  match.slots.every((slot) => slot.participantId !== null);

export function MatchResult({
  tournamentId,
  format,
  match,
  participants,
  onSaved,
}: {
  tournamentId: string;
  format: StageFormat;
  match: PublicMatch;
  participants: ReadonlyMap<string, PublicParticipant>;
  onSaved: (summary: string) => void;
}) {
  if (format === 'FREE_FOR_ALL') {
    return (
      <RankingResult
        tournamentId={tournamentId}
        match={match}
        participants={participants}
        onSaved={onSaved}
      />
    );
  }
  return (
    <DuelResult
      tournamentId={tournamentId}
      match={match}
      participants={participants}
      onSaved={onSaved}
    />
  );
}

/**
 * Partie FFA (#30) : la place et les kills de chacun ; les points en découlent. Toujours
 * corrigible, les parties étant indépendantes.
 */
function RankingResult({
  tournamentId,
  match,
  participants,
  onSaved,
}: {
  tournamentId: string;
  match: PublicMatch;
  participants: ReadonlyMap<string, PublicParticipant>;
  onSaved: (summary: string) => void;
}) {
  const id = useId();
  const done = match.status === 'COMPLETED';
  const [editing, setEditing] = useState(false);
  const [rows, setRows] = useState(() =>
    match.slots.map((slot, index) => ({
      participantId: slot.participantId as string,
      placement: done ? (slot.placement ?? index + 1) : index + 1,
      kills: done ? (slot.score ?? 0) : 0,
    })),
  );
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const name = (participantId: string) => participants.get(participantId)?.displayName ?? '';

  if (done && !editing) {
    return (
      <>
        <p>{matchSummary(match, participants)}.</p>
        <div className={styles.stageButtons}>
          <button
            type="button"
            className={styles.small}
            onClick={() => {
              setError(null);
              setEditing(true);
            }}
          >
            Corriger<span className={styles.srOnly}> le classement de cette partie</span>
          </button>
        </div>
      </>
    );
  }

  const change = (participantId: string, patch: Partial<(typeof rows)[number]>) =>
    setRows(rows.map((row) => (row.participantId === participantId ? { ...row, ...patch } : row)));

  async function save(event: FormEvent) {
    event.preventDefault();
    if (new Set(rows.map((row) => row.placement)).size !== rows.length) {
      setError('Chaque place ne peut être donnée qu’une fois.');
      return;
    }
    setPending(true);
    setError(null);
    try {
      await apiFetch<void>(`/tournaments/${tournamentId}/matches/${match.id}/ranking`, {
        method: 'PUT',
        body: JSON.stringify({ ranking: rows }),
      });
      setEditing(false);
      const winner = rows.find((row) => row.placement === 1);
      onSaved(`${winner ? name(winner.participantId) : ''} gagne la partie`);
    } catch (cause) {
      setError(
        cause instanceof ApiRequestError
          ? (cause.body?.issues?.[0]?.message ?? cause.message)
          : NETWORK_ERROR,
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={(event) => void save(event)} noValidate>
      <fieldset className={styles.resultForm} disabled={pending}>
        <legend>Classement de la partie</legend>
        <table className={styles.rankingTable}>
          <thead>
            <tr>
              <th scope="col">Participant</th>
              <th scope="col">Place</th>
              <th scope="col">Kills</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.participantId}>
                <th scope="row">{name(row.participantId)}</th>
                <td>
                  <select
                    id={`${id}-${row.participantId}-place`}
                    aria-label={`Place de ${name(row.participantId)}`}
                    className={formStyles.input}
                    value={row.placement}
                    onChange={(event) =>
                      change(row.participantId, { placement: Number(event.target.value) })
                    }
                  >
                    {rows.map((_, index) => (
                      <option key={index} value={index + 1}>
                        {index + 1}
                      </option>
                    ))}
                  </select>
                </td>
                <td>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={999}
                    aria-label={`Kills de ${name(row.participantId)}`}
                    className={formStyles.input}
                    value={row.kills}
                    onChange={(event) =>
                      change(row.participantId, {
                        kills: Math.max(0, Math.floor(Number(event.target.value) || 0)),
                      })
                    }
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p role="alert" className={formStyles.fieldError}>
          {error}
        </p>
        <div className={styles.stageButtons}>
          <button type="submit" className={formStyles.submit}>
            {pending ? 'Enregistrement…' : 'Enregistrer le classement'}
          </button>
          {editing && (
            <button type="button" className={styles.small} onClick={() => setEditing(false)}>
              Annuler la correction
            </button>
          )}
        </div>
      </fieldset>
    </form>
  );
}

function DuelResult({
  tournamentId,
  match,
  participants,
  onSaved,
}: {
  tournamentId: string;
  match: PublicMatch;
  participants: ReadonlyMap<string, PublicParticipant>;
  onSaved: (summary: string) => void;
}) {
  const id = useId();
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  // Après un enregistrement, le formulaire disparaît : le focus va sur « Corriger » dès qu'il
  // s'affiche, sinon il retomberait au début de la page.
  const focusCorrect = useRef(false);
  // À l'inverse, en ouvrant une correction, le focus va sur le score enregistré.
  const focusChoice = useRef(false);

  const [a, b] = match.slots;
  const names = [slotName(a, participants), slotName(b, participants)] as const;
  const needed = winsNeeded(match.bestOf);

  if (match.status === 'CANCELLED') {
    return <p>Revanche non nécessaire : le vainqueur du tableau gagnant a remporté la finale.</p>;
  }
  if (a?.isBye && b?.isBye) return <p>Pas de match : aucun qualifié n’arrive ici.</p>;
  if (a?.isBye || b?.isBye) {
    return <p>{a?.isBye ? names[1] : names[0]} : qualifié d’office (exempt).</p>;
  }
  if (!a?.participantId || !b?.participantId) {
    return (
      <p>
        {names[0]} contre {names[1]} : en attente des qualifiés.
      </p>
    );
  }

  if (match.status === 'COMPLETED' && !editing) {
    return (
      <>
        <p>{matchSummary(match, participants)}.</p>
        <div className={styles.stageButtons}>
          <button
            ref={(button) => {
              if (button && focusCorrect.current) {
                focusCorrect.current = false;
                button.focus();
              }
            }}
            type="button"
            className={styles.small}
            onClick={() => {
              setError(null);
              focusChoice.current = true;
              setEditing(true);
            }}
          >
            Corriger
            <span className={styles.srOnly}>
              {' '}
              le résultat de {names[0]} contre {names[1]}
            </span>
          </button>
        </div>
      </>
    );
  }

  async function save(scores: [number, number]) {
    setPending(true);
    setError(null);
    try {
      await apiFetch<void>(`/tournaments/${tournamentId}/matches/${match.id}/result`, {
        method: 'PUT',
        body: JSON.stringify({ scores }),
      });
      const [winner, loser] = scores[0] > scores[1] ? [names[0], names[1]] : [names[1], names[0]];
      setEditing(false);
      focusCorrect.current = true;
      onSaved(`${winner} bat ${loser} ${Math.max(...scores)} à ${Math.min(...scores)}`);
    } catch (cause) {
      setError(
        cause instanceof ApiRequestError
          ? (cause.body?.issues?.[0]?.message ?? cause.message)
          : NETWORK_ERROR,
      );
    } finally {
      setPending(false);
    }
  }

  // Tous les scores possibles du format, vainqueur d'abord : 2-0 et 2-1 en BO3. Un clic suffit,
  // et un score impossible ne peut pas être saisi.
  const outcomes = (winner: 0 | 1) =>
    Array.from({ length: needed }, (_, loserScore) =>
      winner === 0 ? ([needed, loserScore] as const) : ([loserScore, needed] as const),
    );
  const isCurrent = (scores: readonly [number, number]) =>
    match.status === 'COMPLETED' && a.score === scores[0] && b.score === scores[1];

  return (
    <fieldset
      ref={(fieldset) => {
        if (!fieldset || !focusChoice.current) return;
        focusChoice.current = false;
        fieldset.querySelector<HTMLElement>('[aria-pressed="true"], button')?.focus();
      }}
      className={styles.resultForm}
      aria-describedby={`${id}-aide`}
      disabled={pending}
    >
      <legend>
        {names[0]} contre {names[1]}
      </legend>
      <p id={`${id}-aide`} className={formStyles.hint}>
        {pending
          ? 'Enregistrement…'
          : `En ${match.bestOf} manche${match.bestOf > 1 ? 's' : ''} : choisissez le score final.`}
      </p>
      <div className={styles.outcomes}>
        {([0, 1] as const).map((winner) => (
          <div
            key={winner}
            role="group"
            aria-label={`Victoire de ${names[winner]}`}
            className={styles.outcomeGroup}
          >
            <p className={styles.outcomeTitle}>{names[winner]} gagne</p>
            <div className={styles.stageButtons}>
              {outcomes(winner).map((scores) => (
                <button
                  key={scores.join('-')}
                  type="button"
                  className={styles.outcome}
                  aria-pressed={isCurrent(scores) || undefined}
                  onClick={() => void save([scores[0], scores[1]])}
                >
                  {Math.max(...scores)} – {Math.min(...scores)}
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
      <p role="alert" className={formStyles.fieldError}>
        {error}
      </p>
      {editing && (
        <div>
          <button
            type="button"
            className={styles.small}
            onClick={() => {
              focusCorrect.current = true;
              setEditing(false);
            }}
          >
            Annuler la correction
          </button>
        </div>
      )}
    </fieldset>
  );
}
