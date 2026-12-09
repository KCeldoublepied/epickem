import { useInfiniteQuery } from '@tanstack/react-query';
import { ActivityIndicator, FlatList, RefreshControl, StyleSheet, Text, View } from 'react-native';

import { errorMessage, fetchTournaments } from '../api/client';
import { StateMessage } from '../components/StateMessage';
import { TournamentCard } from '../components/TournamentCard';
import type { ScreenProps } from '../navigation';
import { useColors } from '../theme';

/** Liste des tournois publics : chargement page par page, tirer pour rafraîchir. */
export function TournamentsScreen({ navigation }: ScreenProps<'Tournaments'>) {
  const colors = useColors();
  const query = useInfiniteQuery({
    queryKey: ['tournaments'],
    queryFn: ({ pageParam }) => fetchTournaments(pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.nextCursor,
  });

  if (query.isPending) {
    return <StateMessage loading message="Chargement des tournois…" />;
  }
  if (query.isError) {
    return <StateMessage message={errorMessage(query.error)} onRetry={() => query.refetch()} />;
  }

  const tournaments = query.data.pages.flatMap((page) => page.items);

  return (
    <FlatList
      style={{ backgroundColor: colors.background }}
      contentContainerStyle={styles.list}
      data={tournaments}
      keyExtractor={(tournament) => tournament.id}
      renderItem={({ item }) => (
        <TournamentCard
          tournament={item}
          onPress={() => navigation.navigate('Tournament', { slug: item.slug, name: item.name })}
        />
      )}
      ItemSeparatorComponent={() => <View style={styles.separator} />}
      ListHeaderComponent={
        <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
          Tournois
        </Text>
      }
      ListEmptyComponent={
        <Text style={[styles.empty, { color: colors.textMuted }]}>
          Aucun tournoi public pour le moment.
        </Text>
      }
      ListFooterComponent={
        query.isFetchingNextPage ? (
          <ActivityIndicator
            color={colors.link}
            style={styles.footer}
            accessibilityLabel="Chargement de la suite"
          />
        ) : undefined
      }
      onEndReached={() => {
        if (query.hasNextPage && !query.isFetchingNextPage) void query.fetchNextPage();
      }}
      onEndReachedThreshold={0.5}
      refreshControl={
        <RefreshControl
          refreshing={query.isRefetching && !query.isFetchingNextPage}
          onRefresh={() => void query.refetch()}
          colors={[colors.link]}
          tintColor={colors.link}
          progressBackgroundColor={colors.surface}
        />
      }
    />
  );
}

const styles = StyleSheet.create({
  list: {
    padding: 16,
    paddingBottom: 32,
  },
  title: {
    fontSize: 28,
    fontWeight: '700',
    marginBottom: 16,
  },
  separator: {
    height: 12,
  },
  empty: {
    fontSize: 16,
    textAlign: 'center',
    marginTop: 32,
  },
  footer: {
    marginTop: 16,
  },
});
