import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { MIN_TOUCH, useColors } from '../theme';

interface Props {
  /** Affiche un indicateur de chargement au-dessus du message. */
  loading?: boolean;
  message: string;
  /** Bouton « Réessayer », pour une erreur. */
  onRetry?: () => void;
}

/** Écran plein pour un chargement, une erreur ou une liste vide ; annoncé par TalkBack. */
export function StateMessage({ loading, message, onRetry }: Props) {
  const colors = useColors();
  return (
    <View style={styles.container} accessibilityLiveRegion="polite">
      {loading && <ActivityIndicator color={colors.link} size="large" />}
      <Text style={[styles.message, { color: colors.textMuted }]}>{message}</Text>
      {onRetry && (
        <Pressable
          onPress={onRetry}
          accessibilityRole="button"
          style={[styles.button, { backgroundColor: colors.primary }]}
        >
          <Text style={[styles.buttonText, { color: colors.onPrimary }]}>Réessayer</Text>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 16,
    padding: 24,
  },
  message: {
    fontSize: 16,
    textAlign: 'center',
  },
  button: {
    minHeight: MIN_TOUCH,
    justifyContent: 'center',
    borderRadius: 8,
    paddingHorizontal: 20,
  },
  buttonText: {
    fontSize: 16,
    fontWeight: '700',
  },
});
