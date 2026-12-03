import { StyleSheet, Text, View } from 'react-native';

import { Radius, Spacing, Type, useTheme } from '@/constants/theme';

/** Twelve words in two columns. Deliberately not selectable: the words must never reach the clipboard. */
export function WordGrid({ words, hidden }: { words: string[]; hidden: boolean }) {
  const theme = useTheme();
  return (
    <View style={styles.grid}>
      {words.map((word, i) => (
        <View
          key={i}
          accessible
          accessibilityLabel={`Word ${i + 1}: ${hidden ? 'hidden' : word}`}
          style={[styles.cell, { backgroundColor: theme.surface, borderColor: theme.line }]}>
          <Text style={[Type.meta, { color: theme.textSecondary }]}>{i + 1}</Text>
          <Text style={[Type.body, { color: theme.text }]}>{hidden ? '••••••••' : word}</Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  cell: {
    width: '45%',
    flexGrow: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    borderWidth: 1,
    borderRadius: Radius.small,
    padding: Spacing.three,
  },
});
