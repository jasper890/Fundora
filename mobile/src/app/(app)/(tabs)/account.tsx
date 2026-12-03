import Constants from 'expo-constants';
import { router } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Avatar, Body, BrandBar, Button, Card, Heading, ListRow, Screen } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useSession } from '@/hooks/use-session';
import { config } from '@/lib/config';
import { confirmSignOut } from '@/screens/onboarding/sign-out';
import { ROLE, useWalletAddress } from '@/screens/wallet-card';

export default function AccountScreen() {
  const { user, signOut } = useSession();
  const { data: address } = useWalletAddress();
  const [busy, setBusy] = useState(false);
  const roles = [...new Set(user?.memberships.map((m) => ROLE[m.role] ?? m.role))];
  if (user?.is_staff) roles.push('Fundora staff');

  return (
    <Screen top={<BrandBar />} title="Account">
      <Card>
        <View style={styles.identity}>
          <Avatar name={user?.username ?? ''} size={64} />
          <View style={styles.name}>
            <Body>{user?.username ?? '—'}</Body>
            <Body muted>{roles.join(', ') || 'No project role yet'}</Body>
          </View>
        </View>
      </Card>
      <Heading>Projects and wallet</Heading>
      {user?.memberships.map((m) => (
        <ListRow
          key={`${m.program_id}-${m.role}`}
          icon="note"
          title={m.title}
          subtitle={ROLE[m.role] ?? m.role}
          onPress={() => router.push(`/programs/${m.program_id}`)}
        />
      ))}
      <ListRow
        icon="key"
        title="Testnet wallet"
        subtitle={address ? `${address.slice(0, 6)}…${address.slice(-6)}` : 'Not set up on this phone'}
        onPress={() => router.push('/wallet')}
      />
      <Heading>More</Heading>
      <ListRow icon="add" title="Enter an invite code" onPress={() => router.push('/invite/new')} />
      <ListRow icon="forward" title="Open Fundora on the web" onPress={() => WebBrowser.openBrowserAsync(config.webBaseUrl)} />
      <Button
        title="Sign out"
        variant="danger"
        loading={busy}
        hint="Also deletes evidence drafts and reminders on this phone"
        onPress={() =>
          confirmSignOut(async () => {
            setBusy(true);
            await signOut();
          })
        }
      />
      <Body muted>Version {Constants.expoConfig?.version ?? '—'} · Testnet</Body>
    </Screen>
  );
}

const styles = StyleSheet.create({
  identity: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
  name: { flex: 1 },
});
