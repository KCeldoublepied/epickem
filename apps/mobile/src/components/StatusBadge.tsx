import { StyleSheet, Text, View } from 'react-native';
import type { ThemeColors, TournamentStatus } from '@epickem/shared';

import { STATUS_LABELS } from '../format';
import { useColors } from '../theme';

/** Couleur de fond par statut ; le texte est toujours `onBadge` (contraste vérifié). */
const BADGE: Record<TournamentStatus, keyof ThemeColors> = {
  // Un brouillon n'est jamais listé au public ; le fond doit seulement garder un contraste vérifié.
  DRAFT: 'badgeAccent',
  REGISTRATION: 'badgeSuccess',
  IN_PROGRESS: 'badgeLive',
  COMPLETED: 'badgeAccent',
  CANCELLED: 'badgeError',
};

/** Symbole devant le libellé : le statut ne repose jamais sur la couleur seule. */
const SYMBOL: Record<TournamentStatus, string> = {
  DRAFT: '·',
  REGISTRATION: '✓',
  IN_PROGRESS: '●',
  COMPLETED: '♛',
  CANCELLED: '✕',
};

export function StatusBadge({ status }: { status: TournamentStatus }) {
  const colors = useColors();
  return (
    <View style={[styles.badge, { backgroundColor: colors[BADGE[status]] }]}>
      <Text style={[styles.text, { color: colors.onBadge }]}>
        <Text accessibilityElementsHidden importantForAccessibility="no">
          {SYMBOL[status]}{' '}
        </Text>
        {STATUS_LABELS[status]}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    alignSelf: 'flex-start',
    borderRadius: 9999,
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  text: {
    fontSize: 13,
    fontWeight: '700',
  },
});
