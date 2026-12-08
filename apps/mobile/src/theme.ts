import { useColorScheme } from 'react-native';
import { type ThemeColors, themes } from '@epickem/shared';

/**
 * Couleurs de la charte (docs/identite/charte-graphique.md) selon le thème du téléphone,
 * sombre par défaut. Leurs contrastes sont vérifiés par les tests de @epickem/shared.
 */
export function useColors(): ThemeColors {
  return themes[useColorScheme() === 'light' ? 'light' : 'dark'];
}

/** Zone tactile minimale recommandée sur Android (03-A). */
export const MIN_TOUCH = 48;
