import { useQuery } from '@tanstack/react-query';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { errorMessage, fetchTournament } from '../api/client';
import { StateMessage } from '../components/StateMessage';
import { StatusBadge } from '../components/StatusBadge';
import { formatParticipants, formatStart, LOCATION_LABELS } from '../format';
import type { ScreenProps } from '../navigation';
import { useColors } from '../theme';

/** Fiche d'un tournoi. L'arbre et les pronostics viendront avec #17, #18 et les écrans #45 à #48. */
export function TournamentScreen({ route }: ScreenProps<'Tournament'>) {
  const colors = useColors();
  const { slug } = route.params;
  const query = useQuery({ queryKey: ['tournament', slug], queryFn: () => fetchTournament(slug) });

  if (query.isPending) {
    return <StateMessage loading message="Chargement du tournoi…" />;
  }
  if (query.isError) {
    return <StateMessage message={errorMessage(query.error)} onRetry={() => query.refetch()} />;
  }

  const tournament = query.data;
  const location = [LOCATION_LABELS[tournament.locationType], tournament.location]
    .filter(Boolean)
    .join(' · ');
  const rows: [string, string][] = [
    ['Jeu', tournament.game?.name ?? 'À préciser'],
    ['Début', formatStart(tournament.startsAt)],
    ['Lieu', location],
    ['Participants', formatParticipants(tournament)],
    ['Organisé par', tournament.organizer?.displayName ?? '—'],
  ];

  return (
    <ScrollView
      style={{ backgroundColor: colors.background }}
      contentContainerStyle={styles.content}
    >
      <StatusBadge status={tournament.status} />
      <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
        {tournament.name}
      </Text>
      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.divider }]}>
        {rows.map(([label, value]) => (
          // Lu d'un bloc par TalkBack : « Jeu, Rocket League ».
          <View key={label} style={styles.row} accessible accessibilityLabel={`${label}, ${value}`}>
            <Text style={[styles.label, { color: colors.textMuted }]}>{label}</Text>
            <Text style={[styles.value, { color: colors.text }]}>{value}</Text>
          </View>
        ))}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: 16,
    gap: 12,
  },
  title: {
    fontSize: 28,
    fontWeight: '700',
  },
  card: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 16,
    gap: 12,
  },
  row: {
    gap: 2,
  },
  label: {
    fontSize: 14,
  },
  value: {
    fontSize: 16,
    fontWeight: '600',
  },
});
