import { useState } from 'react';
import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import { StyleSheet, Text, View } from 'react-native';
import type { StageFormat, StageMatches } from '@epickem/shared';

import { errorMessage, fetchStageMatches, fetchStages } from '../../api/client';
import { matchSections, participantMap } from '../../bracket';
import { MatchRow } from '../../components/MatchRow';
import { StateMessage } from '../../components/StateMessage';
import { Tabs } from '../../components/Tabs';
import { useColors } from '../../theme';

interface Props {
  slug: string;
  refetchInterval: number | false;
}

/**
 * Onglet « Arbre » : les matchs d'une phase, tour par tour. Sur un téléphone, la liste par tour
 * remplace l'arbre dessiné ; c'est aussi la vue alternative accessible demandée par le sujet (03-A).
 */
export function BracketTab({ slug, refetchInterval }: Props) {
  const [chosenOrder, setChosenOrder] = useState<number | null>(null);
  const stagesQuery = useQuery({ queryKey: ['stages', slug], queryFn: () => fetchStages(slug) });

  const stages = stagesQuery.data ?? [];
  // Par défaut, la phase en cours, sinon la première.
  const stage =
    stages.find((s) => s.order === chosenOrder) ??
    stages.find((s) => s.status === 'IN_PROGRESS') ??
    stages[0];

  const matchesQuery = useQuery({
    queryKey: ['stage-matches', slug, stage?.order],
    queryFn: () => fetchStageMatches(slug, stage?.order ?? 1),
    enabled: stage !== undefined,
    refetchInterval,
  });

  if (stagesQuery.isPending) return <StateMessage loading message="Chargement des phases…" />;
  if (stagesQuery.isError) {
    return (
      <StateMessage
        message={errorMessage(stagesQuery.error)}
        onRetry={() => stagesQuery.refetch()}
      />
    );
  }
  if (!stage) return <StateMessage message="La structure du tournoi n'est pas encore publiée." />;

  return (
    <View style={styles.container}>
      {stages.length > 1 && (
        <Tabs
          tabs={stages.map((s) => ({ key: String(s.order), label: s.name }))}
          selected={String(stage.order)}
          onSelect={(key) => setChosenOrder(Number(key))}
        />
      )}
      <StageMatchesView query={matchesQuery} format={stage.format} />
    </View>
  );
}

function StageMatchesView({
  query,
  format,
}: {
  query: UseQueryResult<StageMatches>;
  format: StageFormat;
}) {
  const colors = useColors();
  if (query.isPending) return <StateMessage loading message="Chargement des matchs…" />;
  if (query.isError) {
    return <StateMessage message={errorMessage(query.error)} onRetry={() => query.refetch()} />;
  }
  const sections = matchSections(format, query.data.matches);
  if (sections.length === 0) {
    return <StateMessage message="Les matchs de cette phase ne sont pas encore générés." />;
  }

  const participants = participantMap(query.data.participants);
  return (
    <View style={styles.sections}>
      {sections.map((section) => (
        <View key={section.key} style={styles.section}>
          {section.title && (
            <Text accessibilityRole="header" style={[styles.sectionTitle, { color: colors.text }]}>
              {section.title}
            </Text>
          )}
          {section.rounds.map((round) => (
            <View key={round.key} style={styles.round}>
              <Text accessibilityRole="header" style={[styles.roundTitle, { color: colors.text }]}>
                {round.label}
              </Text>
              <Text style={{ color: colors.textMuted }}>
                {round.matches.length} match{round.matches.length > 1 ? 's' : ''}
              </Text>
              {round.matches.map((match) => (
                <MatchRow
                  key={match.id}
                  match={match}
                  participants={participants}
                  context={round.label}
                />
              ))}
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: 16 },
  sections: { gap: 24 },
  section: { gap: 16 },
  sectionTitle: { fontSize: 22, fontWeight: '700' },
  round: { gap: 8 },
  roundTitle: { fontSize: 18, fontWeight: '700' },
});
