import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { TournamentSummary } from '@epickem/shared';

import { errorMessage, fetchTournament } from '../api/client';
import { StateMessage } from '../components/StateMessage';
import { StatusBadge } from '../components/StatusBadge';
import { type Tab, Tabs } from '../components/Tabs';
import { LIVE_REFRESH_MS } from '../config';
import { formatParticipants, formatStart, LOCATION_LABELS } from '../format';
import type { ScreenProps } from '../navigation';
import { useColors } from '../theme';
import { BracketTab } from './tournament/BracketTab';
import { ParticipantsTab } from './tournament/ParticipantsTab';
import { ScheduleTab } from './tournament/ScheduleTab';

type TabKey = 'matches' | 'bracket' | 'participants';

const TABS: Tab<TabKey>[] = [
  { key: 'matches', label: 'Matchs' },
  { key: 'bracket', label: 'Arbre' },
  { key: 'participants', label: 'Participants' },
];

/** Avant le début, les inscrits intéressent plus que des matchs pas encore générés. */
const defaultTab = (tournament: TournamentSummary): TabKey =>
  tournament.status === 'REGISTRATION' ? 'participants' : 'matches';

/**
 * Fiche d'un tournoi (#45) : ses informations, puis trois onglets — matchs en direct et
 * résultats, arbre tour par tour, participants. Pendant le tournoi, matchs et arbre se
 * rafraîchissent seuls ; on peut aussi tirer l'écran vers le bas.
 */
export function TournamentScreen({ route }: ScreenProps<'Tournament'>) {
  const colors = useColors();
  const queryClient = useQueryClient();
  const { slug } = route.params;
  const [tab, setTab] = useState<TabKey | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const query = useQuery({ queryKey: ['tournament', slug], queryFn: () => fetchTournament(slug) });

  if (query.isPending) {
    return <StateMessage loading message="Chargement du tournoi…" />;
  }
  if (query.isError) {
    return <StateMessage message={errorMessage(query.error)} onRetry={() => query.refetch()} />;
  }

  const tournament = query.data;
  const live = tournament.status === 'IN_PROGRESS';
  const refetchInterval = live ? LIVE_REFRESH_MS : false;
  const selected = tab ?? defaultTab(tournament);

  const refresh = async () => {
    setRefreshing(true);
    // Toutes les données de ce tournoi : fiche, planning, phases, matchs, participants.
    await queryClient.refetchQueries({ predicate: (q) => q.queryKey[1] === slug });
    setRefreshing(false);
  };

  return (
    <ScrollView
      style={{ backgroundColor: colors.background }}
      contentContainerStyle={styles.content}
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.link} />
      }
    >
      <StatusBadge status={tournament.status} />
      <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
        {tournament.name}
      </Text>
      <TournamentInfo tournament={tournament} />

      <Tabs tabs={TABS} selected={selected} onSelect={setTab} />
      {live && selected !== 'participants' && (
        <Text style={[styles.note, { color: colors.textMuted }]}>
          Mis à jour automatiquement toutes les {LIVE_REFRESH_MS / 1000} secondes.
        </Text>
      )}

      {selected === 'matches' && <ScheduleTab slug={slug} refetchInterval={refetchInterval} />}
      {selected === 'bracket' && <BracketTab slug={slug} refetchInterval={refetchInterval} />}
      {selected === 'participants' && <ParticipantsTab slug={slug} />}
    </ScrollView>
  );
}

function TournamentInfo({ tournament }: { tournament: TournamentSummary }) {
  const colors = useColors();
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
    <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.divider }]}>
      {rows.map(([label, value]) => (
        // Lu d'un bloc par TalkBack : « Jeu, Rocket League ».
        <View key={label} style={styles.row} accessible accessibilityLabel={`${label}, ${value}`}>
          <Text style={[styles.label, { color: colors.textMuted }]}>{label}</Text>
          <Text style={[styles.value, { color: colors.text }]}>{value}</Text>
        </View>
      ))}
    </View>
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
  note: {
    fontSize: 14,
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
