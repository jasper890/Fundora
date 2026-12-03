import { router } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';

import { LeafMark, Tap } from '@/components/ui';
import { Icon } from '@/components/icon';
import { Spacing, Type, useTheme } from '@/constants/theme';

/** Signed-out app bar from the design: back arrow, centred brand. */
export function AuthBar() {
  const theme = useTheme();
  return (
    <View style={styles.bar}>
      <Tap
        accessibilityLabel="Back"
        onPress={() => (router.canGoBack() ? router.back() : router.replace('/welcome'))}
        style={styles.side}>
        {/* The icon set has no back arrow: mirror the forward one. */}
        <View style={styles.mirror}>
          <Icon name="forward" color={theme.text} />
        </View>
      </Tap>
      <View style={styles.brand}>
        <LeafMark />
        <Text style={[Type.section, { color: theme.text }]}>Fundora</Text>
      </View>
      <View style={styles.side} />
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', minHeight: 52 },
  side: { width: 48, height: 48, justifyContent: 'center' },
  mirror: { transform: [{ scaleX: -1 }], alignSelf: 'flex-start' },
  brand: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: Spacing.two },
});
