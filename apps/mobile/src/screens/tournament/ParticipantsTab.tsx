import { useQuery } from '@tanstack/react-query';
import { StyleSheet, Text, View } from 'react-native';

import { errorMessage, fetchParticipants } from '../../api/client';
import { bySeedThenName } from '../../bracket';
import { StateMessage } from '../../components/StateMessage';
import { useColors } from '../../theme';

/** Onglet « Participants » : rangés par tête de série, puis par nom. */
export function ParticipantsTab({ slug }: { slug: string }) {
  const colors = useColors();
  const query = useQuery({
    queryKey: ['participants', slug],
    queryFn: () => fetchParticipants(slug),
  });

  if (query.isPending) return <StateMessage loading message="Chargement des participants…" />;
  if (query.isError) {
    return <StateMessage message={errorMessage(query.error)} onRetry={() => query.refetch()} />;
  }
  if (query.data.length === 0) return <StateMessage message="Aucun participant pour l'instant." />;

  const participants = [...query.data].sort(bySeedThenName);
  return (
    <View style={[styles.list, { backgroundColor: colors.surface, borderColor: colors.divider }]}>
      {participants.map((participant, index) => (
        <View
          key={participant.id}
          accessible
          accessibilityLabel={
            participant.seed === null
              ? participant.displayName
              : `${participant.displayName}, tête de série ${participant.seed}`
          }
          style={[
            styles.row,
            index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.divider },
          ]}
        >
          <Text style={[styles.seed, { color: colors.accent }]}>
            {participant.seed === null ? '–' : `#${participant.seed}`}
          </Text>
          <Text style={[styles.name, { color: colors.text }]}>{participant.displayName}</Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { borderWidth: 1, borderRadius: 12, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, minHeight: 48 },
  seed: { width: 40, fontSize: 16, fontWeight: '700' },
  name: { flex: 1, fontSize: 16 },
});
