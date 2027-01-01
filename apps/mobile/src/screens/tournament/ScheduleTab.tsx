import { useQuery } from '@tanstack/react-query';
import { StyleSheet, Text, View } from 'react-native';
import type { ScheduledMatch } from '@epickem/shared';

import { errorMessage, fetchSchedule } from '../../api/client';
import { participantMap } from '../../bracket';
import { MatchRow } from '../../components/MatchRow';
import { StateMessage } from '../../components/StateMessage';
import { useColors } from '../../theme';

interface Props {
  slug: string;
  /** Intervalle de rafraîchissement en millisecondes, ou false hors direct. */
  refetchInterval: number | false;
}

/** Onglet « Matchs » : en direct, à venir, derniers résultats. */
export function ScheduleTab({ slug, refetchInterval }: Props) {
  const colors = useColors();
  const query = useQuery({
    queryKey: ['schedule', slug],
    queryFn: () => fetchSchedule(slug),
    refetchInterval,
  });

  if (query.isPending) return <StateMessage loading message="Chargement des matchs…" />;
  if (query.isError) {
    return <StateMessage message={errorMessage(query.error)} onRetry={() => query.refetch()} />;
  }

  const { live, upcoming, recent } = query.data;
  if (live.length + upcoming.length + recent.length === 0) {
    return <StateMessage message="Aucun match programmé pour l'instant." />;
  }

  const participants = participantMap(query.data.participants);
  const sections: [string, ScheduledMatch[], string][] = [
    ['En direct', live, 'Aucun match en cours.'],
    ['À venir', upcoming, 'Aucun match à venir.'],
    ['Derniers résultats', recent, 'Aucun résultat pour l’instant.'],
  ];

  return (
    <View style={styles.container}>
      {sections.map(([title, matches, empty]) => (
        <View key={title} style={styles.section}>
          <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
            {title}
          </Text>
          {matches.length === 0 ? (
            <Text style={{ color: colors.textMuted }}>{empty}</Text>
          ) : (
            matches.map((match) => (
              <MatchRow
                key={match.id}
                match={match}
                participants={participants}
                context={match.stage.name}
              />
            ))
          )}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: 20 },
  section: { gap: 8 },
  title: { fontSize: 20, fontWeight: '700' },
});
