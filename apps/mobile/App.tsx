import { useState } from 'react';
import { StatusBar } from 'expo-status-bar';
import { DarkTheme, DefaultTheme, NavigationContainer, type Theme } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useColorScheme } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { APP_NAME } from '@epickem/shared';

import type { RootStackParamList } from './src/navigation';
import { TournamentScreen } from './src/screens/TournamentScreen';
import { TournamentsScreen } from './src/screens/TournamentsScreen';
import { useColors } from './src/theme';

const Stack = createNativeStackNavigator<RootStackParamList>();

export default function App() {
  // Un seul client par application : il garde en cache les réponses de l'API.
  const [queryClient] = useState(
    () => new QueryClient({ defaultOptions: { queries: { retry: 1, staleTime: 30_000 } } }),
  );
  const colors = useColors();
  const isLight = useColorScheme() === 'light';

  // Couleurs de la charte appliquées à la navigation (en-têtes, fonds d'écran).
  const base = isLight ? DefaultTheme : DarkTheme;
  const navigationTheme: Theme = {
    ...base,
    colors: {
      ...base.colors,
      primary: colors.link,
      background: colors.background,
      card: colors.surface,
      text: colors.text,
      border: colors.divider,
    },
  };

  return (
    <QueryClientProvider client={queryClient}>
      <SafeAreaProvider>
        <NavigationContainer theme={navigationTheme}>
          <Stack.Navigator>
            <Stack.Screen
              name="Tournaments"
              component={TournamentsScreen}
              options={{ title: APP_NAME }}
            />
            <Stack.Screen
              name="Tournament"
              component={TournamentScreen}
              options={({ route }) => ({ title: route.params.name })}
            />
          </Stack.Navigator>
        </NavigationContainer>
        <StatusBar style={isLight ? 'dark' : 'light'} />
      </SafeAreaProvider>
    </QueryClientProvider>
  );
}
