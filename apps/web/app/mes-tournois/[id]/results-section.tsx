'use client';

import { type FormEvent, useId, useMemo, useRef, useState } from 'react';
import {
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
}: {
  tournamentId: string;
  format: StageFormat;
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
  const sections = useMemo(() => bracketSections(format, matches), [format, matches]);

  return sections.flatMap((section) =>
    section.rounds.map((round) => (
      <div key={`${section.key}-${round.key}`} className={styles.round}>
        <h3>{round.label}</h3>
        <ul className={styles.entries}>
          {round.matches.map((match) => (
            <li key={match.id} className={styles.entry}>
              <MatchResult
                tournamentId={tournamentId}
                match={match}
                participants={byId}
                onSaved={onSaved}
              />
            </li>
          ))}
        </ul>
      </div>
    )),
  );
}

function MatchResult({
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
  const [scores, setScores] = useState(['', '']);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  // Après un enregistrement, le formulaire disparaît : le focus va sur « Corriger » dès qu'il
  // s'affiche, sinon il retomberait au début de la page.
  const focusCorrect = useRef(false);

  const [a, b] = match.slots;
  const names = [slotName(a, participants), slotName(b, participants)] as const;
  const needed = winsNeeded(match.bestOf);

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
              setScores([String(a.score ?? ''), String(b.score ?? '')]);
              setError(null);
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

  async function submit(event: FormEvent) {
    event.preventDefault();
    const values = scores.map((value) => (value.trim() === '' ? NaN : Number(value)));
    if (values.some((value) => !Number.isInteger(value))) {
      setError('Indiquez les manches gagnées par chacun.');
      return;
    }
    setPending(true);
    setError(null);
    try {
      await apiFetch<void>(`/tournaments/${tournamentId}/matches/${match.id}/result`, {
        method: 'PUT',
        body: JSON.stringify({ scores: values }),
      });
      const [first, second] = values as [number, number];
      const [winner, loser] = first > second ? [names[0], names[1]] : [names[1], names[0]];
      setEditing(false);
      focusCorrect.current = true;
      onSaved(`${winner} bat ${loser} ${Math.max(first, second)} à ${Math.min(first, second)}`);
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
    <form className={styles.resultForm} onSubmit={(event) => void submit(event)} noValidate>
      <fieldset aria-describedby={`${id}-aide ${id}-erreur`} disabled={pending}>
        <legend>
          {names[0]} contre {names[1]}
        </legend>
        <p id={`${id}-aide`} className={formStyles.hint}>
          En {match.bestOf} manche{match.bestOf > 1 ? 's' : ''} : {needed} pour gagner.
        </p>
        <div className={styles.resultFields}>
          {names.map((name, index) => (
            <div key={index} className={formStyles.field}>
              <label className={formStyles.label} htmlFor={`${id}-score-${index}`}>
                Manches de {name}
              </label>
              <input
                id={`${id}-score-${index}`}
                className={formStyles.input}
                type="number"
                inputMode="numeric"
                min={0}
                max={needed}
                value={scores[index]}
                aria-invalid={error ? true : undefined}
                onChange={(event) =>
                  setScores((current) =>
                    current.map((value, i) => (i === index ? event.target.value : value)),
                  )
                }
              />
            </div>
          ))}
        </div>
        <p id={`${id}-erreur`} role="alert" className={formStyles.fieldError}>
          {error}
        </p>
        <div className={styles.stageButtons}>
          <button type="submit" className={styles.small}>
            {pending ? 'Enregistrement…' : 'Enregistrer le résultat'}
          </button>
          {editing && (
            <button type="button" className={styles.small} onClick={() => setEditing(false)}>
              Annuler
            </button>
          )}
        </div>
      </fieldset>
    </form>
  );
}
