import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as Clipboard from 'expo-clipboard';
import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';

import { AmountCard, Banner, Body, Button, Details, ListRow, Notice } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useSession } from '@/hooks/use-session';
import type { SessionInfo } from '@/lib/api/schemas';
import { formatTestnetXlm } from '@/lib/format/amount';
import { canCreateWallet, deleteWallet, getWalletAddress, walletSupported } from '@/lib/wallet/wallet';
import { fundWithFriendbot, testnetBalance } from '@/lib/wallet/testnet';

export const ROLE: Record<string, string> = { SPONSOR: 'Sponsor', VERIFIER: 'Verifier', RECIPIENT: 'Recipient' };

export function useWalletAddress() {
  return useQuery({ queryKey: ['wallet'], queryFn: getWalletAddress, staleTime: Infinity });
}

/** "Project (Role)" for every membership linked to this address. */
export function linkedProjects(user: SessionInfo | null, address: string) {
  return (user?.memberships ?? [])
    .filter((m) => m.public_wallet === address)
    .map((m) => `${m.title} (${ROLE[m.role] ?? m.role})`);
}

/** Why this phone cannot hold a wallet, or null when it can. */
export function walletUnavailable(): string | null {
  if (canCreateWallet()) return null;
  return walletSupported
    ? 'Set up fingerprint or face unlock on this phone first.'
    : 'The phone wallet needs the Fundora Android app build. It is not available in Expo Go or on iOS yet.';
}

export function confirmDeleteWallet(linked: string[], noWords: boolean, onDelete: () => void) {
  const link = linked.length > 0 ? `It is linked to ${linked.join(', ')}. ` : '';
  Alert.alert(
    'Delete this wallet?',
    noWords
      ? `This wallet has no recovery words, so there is no backup. ${link}You will not be able to sign awards linked to this address on this phone, a new wallet will not match them, and its Testnet XLM is lost.`
      : `You can get it back only with its 12 recovery words. A wallet created before recovery words existed cannot be restored. ${link}Until it is restored you cannot sign awards linked to this address on this phone, and a new wallet will not match them.`,
    [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: onDelete },
    ],
  );
}

/** The Wallet tab: balance, address, Friendbot activation, recovery and delete. */
export function WalletCard() {
  const queryClient = useQueryClient();
  const { user } = useSession();
  const { data: address, isPending } = useWalletAddress();
  const balance = useQuery({
    queryKey: ['wallet-balance', address],
    queryFn: () => testnetBalance(address!),
    enabled: !!address,
  });
  const [busy, setBusy] = useState<null | 'fund' | 'delete'>(null);
  const [message, setMessage] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);

  const run = async (kind: NonNullable<typeof busy>, task: () => Promise<string>) => {
    setBusy(kind);
    setMessage(null);
    try {
      setMessage({ tone: 'success', text: await task() });
    } catch (e) {
      setMessage({ tone: 'danger', text: e instanceof Error ? e.message : 'Something went wrong.' });
    } finally {
      setBusy(null);
      await queryClient.invalidateQueries({ queryKey: ['wallet'] });
      await queryClient.invalidateQueries({ queryKey: ['wallet-balance'] });
    }
  };

  if (isPending) return null;
  const status = message ? <Notice tone={message.tone}>{message.text}</Notice> : null;

  if (!address) {
    const unavailable = walletUnavailable();
    return (
      <View style={styles.stack}>
        <Body muted>
          Create or restore a Stellar Testnet wallet on this phone to sign award actions here. Its secret key stays in
          this phone&apos;s secure storage and is unlocked with your fingerprint or face. Testnet XLM has no real value.
        </Body>
        <Notice tone="warning">
          Write down its 12 recovery words. Without them, losing this phone, deleting the wallet, or resetting
          fingerprint or face unlock loses the wallet. The wallet belongs to this phone: anyone who signs in here uses
          it.
        </Notice>
        {unavailable ? <Notice tone="warning">{unavailable}</Notice> : null}
        {status}
        <Button title="Set up wallet" disabled={!!unavailable} onPress={() => router.push('/onboarding/wallet')} />
      </View>
    );
  }

  const linked = linkedProjects(user, address);
  const others = [...new Set((user?.memberships ?? []).map((m) => m.public_wallet).filter((w) => w && w !== address))];
  const funded = typeof balance.data === 'string';

  return (
    <View style={styles.stack}>
      <AmountCard
        label="Wallet balance"
        chip="Stellar Testnet"
        amount={
          balance.isPending
            ? 'Checking…'
            : balance.error
              ? 'Unavailable'
              : funded
                ? formatTestnetXlm(balance.data!)
                : 'Not activated'
        }
        caption={funded ? 'Stellar keeps part of it as a reserve you cannot spend' : undefined}
      />
      <Details
        rows={[
          { label: 'Address (receive Testnet XLM here)', value: address, mono: true },
          { label: 'Network', value: 'Stellar Testnet' },
        ]}
      />
      <View style={styles.row}>
        <Button
          title="Copy address"
          variant="secondary"
          grow
          onPress={async () => {
            await Clipboard.setStringAsync(address);
            setMessage({ tone: 'success', text: 'Address copied.' });
          }}
        />
        <Button title="Refresh" variant="secondary" grow loading={balance.isFetching} onPress={() => balance.refetch()} />
      </View>
      {funded ? <Banner title="Wallet active on Stellar Testnet" /> : null}
      {balance.data === null ? (
        <Banner tone="warning" title="Not activated">
          Activate it to pay transaction fees.
        </Banner>
      ) : null}
      {status}
      {balance.isPending || funded ? null : (
        <Button
          title="Activate my Testnet wallet"
          hint="Free from Stellar's Friendbot; pays transaction fees"
          loading={busy === 'fund'}
          onPress={() =>
            run('fund', async () =>
              (await fundWithFriendbot(address)) ? 'Funded with Testnet XLM.' : 'This wallet is already active.',
            )
          }
        />
      )}
      {linked.length > 0 ? <Notice tone="success">Linked to {linked.join(', ')}.</Notice> : null}
      {others.length > 0 ? (
        <Notice tone="warning">
          {linked.length > 0 ? 'Some of your programs' : 'Your programs'} use a different wallet ({others
            .map((w) => `${w!.slice(0, 6)}…${w!.slice(-6)}`)
            .join(', ')}). Sign those awards on the web with that wallet.
        </Notice>
      ) : null}
      {linked.length === 0 ? (
        <Notice>
          This wallet is not linked to a project yet. It is linked when you accept an invitation and prove you own it.
          Wallets cannot change after an award is deployed.
        </Notice>
      ) : null}
      <ListRow icon="key" title="Recovery words" subtitle="Back them up and check them" onPress={() => router.push('/onboarding/wallet')} />
      <ListRow icon="restore" title="Restore with recovery words" onPress={() => router.push('/onboarding/restore')} />
      <ListRow icon="note" title="Activity" subtitle="Your project transactions" onPress={() => router.push('/activity')} />
      <Button
        title="Delete wallet from this phone"
        variant="danger"
        loading={busy === 'delete'}
        onPress={() =>
          confirmDeleteWallet(linked, false, () =>
            run('delete', async () => (await deleteWallet(), 'Wallet deleted from this phone.')),
          )
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: Spacing.three },
  row: { flexDirection: 'row', gap: Spacing.two },
});
