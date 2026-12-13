import { Pressable, StyleSheet, Text, View } from 'react-native';

import { MIN_TOUCH, useColors } from '../theme';

export interface Tab<Key extends string> {
  key: Key;
  label: string;
}

interface Props<Key extends string> {
  tabs: Tab<Key>[];
  selected: Key;
  onSelect: (key: Key) => void;
}

/**
 * Onglets en ligne. TalkBack annonce « onglet, sélectionné » ; l'onglet actif est aussi
 * souligné et en gras, pas seulement coloré.
 */
export function Tabs<Key extends string>({ tabs, selected, onSelect }: Props<Key>) {
  const colors = useColors();
  return (
    <View accessibilityRole="tablist" style={[styles.list, { borderColor: colors.divider }]}>
      {tabs.map((tab) => {
        const active = tab.key === selected;
        return (
          <Pressable
            key={tab.key}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            onPress={() => onSelect(tab.key)}
            style={[styles.tab, { borderBottomColor: active ? colors.accent : 'transparent' }]}
          >
            <Text
              style={[
                styles.label,
                {
                  color: active ? colors.text : colors.textMuted,
                  fontWeight: active ? '700' : '500',
                },
              ]}
            >
              {tab.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  list: {
    flexDirection: 'row',
    borderBottomWidth: 1,
  },
  tab: {
    flex: 1,
    minHeight: MIN_TOUCH,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
    borderBottomWidth: 3,
  },
  label: {
    fontSize: 16,
  },
});
