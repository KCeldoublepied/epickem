'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { type FormEvent, useState } from 'react';
import type { ExternalTournamentSummary, TournamentSummary } from '@epickem/shared';

import { ApiRequestError, apiFetch, NETWORK_ERROR } from '../api-client';
import { Field, fieldId } from './form-fields';
import formStyles from './tournament-form.module.css';
import styles from './tournois.module.css';

const DATE_FORMAT = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium' });
const FIELD = fieldId('url');

const isUrl = (value: string) => /^https?:\/\//i.test(value);

/**
 * Import d'un tournoi start.gg : l'adresse du tournoi l'importe directement, un nom lance une
 * recherche. Importer deux fois le même tournoi met ses données à jour.
 */
export function ImportTournamentForm() {
  const router = useRouter();
  const [error, setError] = useState<string>();
  const [alert, setAlert] = useState<string | null>(null);
  const [loggedOut, setLoggedOut] = useState(false);
  const [pending, setPending] = useState(false);
  const [results, setResults] = useState<ExternalTournamentSummary[] | null>(null);

  async function run(action: () => Promise<void>) {
    setPending(true);
    setError(undefined);
    setAlert(null);
    try {
      await action();
    } catch (cause) {
      if (!(cause instanceof ApiRequestError)) setAlert(NETWORK_ERROR);
      else if (cause.status === 401) setLoggedOut(true);
      else if (cause.body?.issues?.[0]) {
        setError(cause.body.issues[0].message);
        document.getElementById(FIELD)?.focus();
      } else setAlert(cause.message);
    } finally {
      setPending(false);
    }
  }

  const importUrl = (url: string) =>
    run(async () => {
      const { slug } = await apiFetch<TournamentSummary>('/imports', {
        method: 'POST',
        body: JSON.stringify({ url }),
      });
      router.push(`/tournois/voir/${slug}`);
    });

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = new FormData(event.currentTarget).get('url')?.toString().trim() ?? '';
    if (isUrl(value)) return importUrl(value);
    return run(async () => {
      setResults(
        await apiFetch<ExternalTournamentSummary[]>(
          `/imports/search?${new URLSearchParams({ q: value })}`,
        ),
      );
    });
  }

  return (
    <>
      <div role="alert">
        {loggedOut && (
          <div className={formStyles.alert}>
            <p>
              <Link href="/connexion">Connectez-vous</Link> pour importer un tournoi.
            </p>
          </div>
        )}
        {alert && (
          <div className={formStyles.alert}>
            <p>{alert}</p>
          </div>
        )}
      </div>

      <form
        className={formStyles.form}
        aria-label="Importer un tournoi"
        noValidate
        onSubmit={(event) => void handleSubmit(event)}
      >
        <fieldset className={formStyles.section} disabled={pending}>
          <legend>Tournoi start.gg</legend>
          <Field
            id={FIELD}
            label="Adresse ou nom du tournoi"
            hint="Exemple : https://www.start.gg/tournament/mon-tournoi/event/mon-epreuve"
            error={error}
            wide
          >
            {(props) => (
              <input {...props} name="url" className={formStyles.input} maxLength={500} required />
            )}
          </Field>
        </fieldset>

        <div className={formStyles.actions}>
          <p className={formStyles.hint}>
            Un tournoi importé est en lecture seule : ses résultats viennent de start.gg.
          </p>
          <button type="submit" className={formStyles.submit} disabled={pending || loggedOut}>
            {pending ? 'Un instant…' : 'Importer ou rechercher'}
          </button>
        </div>
      </form>

      <div role="status">
        {pending && <p className={styles.status}>Récupération des données sur start.gg…</p>}
        {!pending && results?.length === 0 && (
          <p className={styles.status}>Aucun tournoi trouvé à ce nom.</p>
        )}
      </div>
      {results && results.length > 0 && (
        <ul className={styles.grid} aria-label="Résultats de la recherche">
          {results.map((result) => (
            <li key={`${result.connector}-${result.externalId}`}>
              <article className={styles.card}>
                <h2 className={styles.cardTitle}>{result.name}</h2>
                <dl className={styles.details}>
                  <dt>Jeu</dt>
                  <dd>{result.game ?? 'Non précisé'}</dd>
                  <dt>Début</dt>
                  <dd className="tabular">
                    {result.startsAt
                      ? DATE_FORMAT.format(new Date(result.startsAt))
                      : 'Non précisé'}
                  </dd>
                  <dt>Inscrits</dt>
                  <dd className="tabular">{result.participantCount ?? 'Non précisé'}</dd>
                </dl>
                <div className={styles.cardActions}>
                  <button
                    type="button"
                    className={styles.primary}
                    disabled={pending}
                    aria-label={`Importer ${result.name}`}
                    onClick={() => void importUrl(result.url)}
                  >
                    Importer
                  </button>
                </div>
              </article>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
