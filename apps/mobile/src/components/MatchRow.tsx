import { StyleSheet, Text, View } from 'react-native';
import type { PublicMatch, PublicMatchSlot, PublicParticipant } from '@epickem/shared';

import { matchStatusText, matchSummary, scoreText, slotName } from '../bracket';
import { useColors } from '../theme';

interface Props {
  match: PublicMatch;
  participants: ReadonlyMap<string, PublicParticipant>;
  /** Où se joue le match (« Phase finale », « Demi-finales ») : affiché et lu par TalkBack. */
  context?: string;
}

/**
 * Un match : ses deux participants, le score et l'état. TalkBack le lit d'un bloc, en une phrase
 * (« Demi-finales, Alpha bat Delta 2 à 0 »). Le vainqueur est en gras et marqué ✓, pas seulement
 * coloré.
 */
export function MatchRow({ match, participants, context }: Props) {
  const colors = useColors();
  const summary = matchSummary(match, participants);
  const live = match.status === 'LIVE';

  return (
    <View
      accessible
      accessibilityLabel={context ? `${context}, ${summary}` : summary}
      style={[
        styles.card,
        { backgroundColor: colors.surface, borderColor: live ? colors.accent : colors.divider },
      ]}
    >
      <View style={styles.top}>
        <Text style={[styles.context, { color: colors.textMuted }]} numberOfLines={1}>
          {context ?? `BO${match.bestOf}`}
        </Text>
        <Text style={[styles.status, { color: live ? colors.accent : colors.textMuted }]}>
          {live ? '● ' : ''}
          {matchStatusText(match)}
        </Text>
      </View>
      {[0, 1].map((index) => (
        <SlotLine key={index} slot={match.slots[index]} participants={participants} />
      ))}
    </View>
  );
}

function SlotLine({
  slot,
  participants,
}: {
  slot: PublicMatchSlot | undefined;
  participants: ReadonlyMap<string, PublicParticipant>;
}) {
  const colors = useColors();
  const winner = slot?.isWinner === true;
  const known = Boolean(slot?.participantId);
  return (
    <View style={styles.slot}>
      <Text
        style={[
          styles.name,
          {
            color: known ? colors.text : colors.textMuted,
            fontWeight: winner ? '700' : '400',
          },
        ]}
        numberOfLines={1}
      >
        {slotName(slot, participants)}
        {winner ? ' ✓' : ''}
      </Text>
      <Text style={[styles.score, { color: colors.text, fontWeight: winner ? '700' : '400' }]}>
        {scoreText(slot)}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    gap: 6,
  },
  top: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
  },
  context: {
    flexShrink: 1,
    fontSize: 14,
  },
  status: {
    fontSize: 14,
    fontWeight: '600',
  },
  slot: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 12,
  },
  name: {
    flexShrink: 1,
    fontSize: 16,
  },
  score: {
    fontSize: 16,
    minWidth: 24,
    textAlign: 'right',
  },
});
