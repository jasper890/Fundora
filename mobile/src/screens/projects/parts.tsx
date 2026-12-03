import { router, Stack } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { Icon, type IconName } from '@/components/icon';
import { Body, Button, ListRow, Notice, Pill, Screen } from '@/components/ui';
import { Radius, useTheme } from '@/constants/theme';
import type { ActivityItem } from '@/lib/api/schemas';
import { formatDeadline } from '@/lib/format/date';

import { actionName, activityAmount, statusLabel } from './labels';

/** The design's top-left icon tile on empty, unavailable and done screens. */
export function IconTile({ icon }: { icon: IconName }) {
  const theme = useTheme();
  return (
    <View style={[styles.tile, { backgroundColor: theme.accentSoft }]}>
      <Icon name={icon} size={32} color={theme.accent} />
    </View>
  );
}

export const back = () => (router.canGoBack() ? router.back() : router.replace('/'));

/** 38: the server does not say whether it exists, so neither do we. */
export function Unavailable({ title = 'Project unavailable', message }: { title?: string; message?: string }) {
  return (
    <Screen
      header
      title={title}
      footer={
        <>
          <Button title="Back to Projects" arrow onPress={() => router.dismissTo('/')} />
          <Button title="Back" variant="link" onPress={back} />
        </>
      }>
      <Stack.Screen options={{ title: 'Fundora' }} />
      <IconTile icon="lock" />
      <Body>{message ?? 'This account cannot open the requested project.'}</Body>
      <Notice>Return to Projects or open account support.</Notice>
    </Screen>
  );
}

export function ActivityRow({ item }: { item: ActivityItem }) {
  const status = statusLabel(item.kind, item.status);
  return (
    <ListRow
      icon={item.direction === 'in' ? 'incoming' : item.direction === 'out' ? 'outgoing' : 'note'}
      title={actionName(item.action, item.kind)}
      subtitle={`${item.award_title} · ${formatDeadline(item.at)}`}
      value={activityAmount(item)}
      chip={<Pill label={status.label} tone={status.tone} />}
      // Review notes have no transaction of their own: they open their award.
      onPress={() => router.push(item.kind === 'chain' ? `/receipts/${item.id}` : `/awards/${item.award_id}`)}
    />
  );
}

const styles = StyleSheet.create({
  tile: { width: 64, height: 64, borderRadius: Radius.card, alignItems: 'center', justifyContent: 'center' },
});
