import { Image } from 'expo-image';
import type { Tabs } from 'expo-router/js-tabs';
import { useEffect, type ComponentProps } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon, type IconName } from '@/components/icon';
import { Duration, pressSpring } from '@/constants/motion';
import { Spacing, Type, useTheme } from '@/constants/theme';

type Props = Parameters<NonNullable<ComponentProps<typeof Tabs>['tabBar']>>[0];

export type TabName = 'index' | 'reviews' | 'activity' | 'wallet' | 'staff' | 'account';

// Figma tab icons; Reviews and Staff are not in the design's bar, so they use Material symbols.
const TABS: Record<TabName, { label: string; art?: number; icon?: IconName }> = {
  index: { label: 'Projects', art: require('../../assets/figma/tab-projects.svg') },
  reviews: { label: 'Reviews', icon: 'reviews' },
  activity: { label: 'Activity', art: require('../../assets/figma/tab-activity.svg') },
  wallet: { label: 'Wallet', art: require('../../assets/figma/tab-wallet.svg') },
  staff: { label: 'Support', icon: 'support' },
  account: { label: 'Account', art: require('../../assets/figma/tab-account.svg') },
};

function Item({ name, focused, onPress }: { name: TabName; focused: boolean; onPress: () => void }) {
  const theme = useTheme();
  const tab = TABS[name];
  const color = focused ? theme.accent : theme.textSecondary;
  const progress = useSharedValue(focused ? 1 : 0);
  useEffect(() => {
    progress.set(focused ? withSpring(1, pressSpring) : withTiming(0, { duration: Duration.fast }));
  }, [focused, progress]);
  const pill = useAnimatedStyle(() => ({ opacity: progress.value, transform: [{ scaleX: 0.5 + progress.value * 0.5 }] }));

  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityLabel={tab.label}
      accessibilityState={{ selected: focused }}
      onPress={onPress}
      style={styles.item}>
      <View style={styles.iconBox}>
        <Animated.View style={[StyleSheet.absoluteFill, styles.pill, { backgroundColor: theme.accentSoft }, pill]} />
        {tab.art ? (
          <Image source={tab.art} style={styles.art} tintColor={color} contentFit="contain" />
        ) : (
          <Icon name={tab.icon!} size={21} color={color} />
        )}
      </View>
      <Text style={[Type.meta, { color }]} numberOfLines={1}>
        {tab.label}
      </Text>
    </Pressable>
  );
}

export function TabBar({ state, emitter, navigateToTab, hidden }: Props & { hidden?: TabName }) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View
      accessibilityRole="tablist"
      style={[styles.bar, { backgroundColor: theme.surface, borderTopColor: theme.line, paddingBottom: insets.bottom + Spacing.one }]}>
      {state.routes.map((route, index) => {
        const name = route.name as TabName;
        if (!TABS[name] || name === hidden) return null;
        const focused = state.index === index;
        return (
          <Item
            key={route.key}
            name={name}
            focused={focused}
            onPress={() => {
              const event = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
              if (!focused && !event.defaultPrevented) navigateToTab(route.key);
            }}
          />
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', paddingTop: Spacing.one, paddingHorizontal: Spacing.two, borderTopWidth: StyleSheet.hairlineWidth },
  item: { flex: 1, minHeight: 56, alignItems: 'center', justifyContent: 'center', gap: 2 },
  iconBox: { width: 56, height: 28, alignItems: 'center', justifyContent: 'center' },
  pill: { borderRadius: 16 },
  art: { width: 21, height: 21 },
});
