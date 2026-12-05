import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { TournamentSummary } from '@epickem/shared';

import { formatParticipants, formatStart, STATUS_LABELS } from '../format';
import { MIN_TOUCH, useColors } from '../theme';
import { StatusBadge } from './StatusBadge';

interface Props {
  tournament: TournamentSummary;
  onPress: () => void;
}

/** Carte d'un tournoi dans la liste. TalkBack la lit comme un seul bouton, avec un résumé. */
export function TournamentCard({ tournament, onPress }: Props) {
  const colors = useColors();
  const game = tournament.game?.name ?? 'Jeu à préciser';
  const start = formatStart(tournament.startsAt);
  const participants = formatParticipants(tournament);

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${tournament.name}, ${game}, ${STATUS_LABELS[tournament.status]}, ${start}, ${participants}`}
      accessibilityHint="Ouvre le tournoi"
      style={({ pressed }) => [
        styles.card,
        {
          backgroundColor: pressed ? colors.surfaceRaised : colors.surface,
          borderColor: colors.divider,
        },
      ]}
    >
      <View style={styles.top}>
        <Text style={[styles.game, { color: colors.textMuted }]} numberOfLines={1}>
          {game}
        </Text>
        <StatusBadge status={tournament.status} />
      </View>
      <Text style={[styles.name, { color: colors.text }]}>{tournament.name}</Text>
      <Text style={[styles.meta, { color: colors.textMuted }]}>
        {start} · {participants}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    minHeight: MIN_TOUCH,
    borderWidth: 1,
    borderRadius: 12,
    padding: 16,
    gap: 6,
  },
  top: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  game: {
    flexShrink: 1,
    fontSize: 14,
  },
  name: {
    fontSize: 18,
    fontWeight: '700',
  },
  meta: {
    fontSize: 14,
  },
});
