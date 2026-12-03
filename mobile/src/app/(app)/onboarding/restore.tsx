import { useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { usePreventScreenCapture } from 'expo-screen-capture';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Body, Button, Details, Field, Hero, Notice, Screen } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useSession } from '@/hooks/use-session';
import { restoreWallet } from '@/lib/wallet/wallet';
import { walletUnavailable } from '@/screens/wallet-card';

const EMPTY = Array<string>(12).fill('');

export default function RestoreWalletScreen() {
  usePreventScreenCapture('onboarding-restore'); // recovery words are typed here
  const { user } = useSession();
  const queryClient = useQueryClient();
  const [words, setWords] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<'form' | 'mismatch' | 'restored'>('form');

  // With exactly one enrolled address, refuse words for any other wallet.
  const enrolled = [...new Set((user?.memberships ?? []).map((m) => m.public_wallet).filter(Boolean))];
  const expected = enrolled.length === 1 ? enrolled[0] : undefined;
  const unavailable = walletUnavailable();

  const restore = async () => {
    setBusy(true);
    setError(null);
    try {
      await restoreWallet(words, expected);
      setWords(EMPTY);
      await queryClient.invalidateQueries({ queryKey: ['wallet'] });
      await queryClient.invalidateQueries({ queryKey: ['wallet-balance'] });
      setView('restored');
    } catch (e) {
      const message = e instanceof Error ? e.message : 'Could not restore the wallet.';
      // restoreWallet's wording for words that derive another address than the expected one.
      if (message.startsWith('These recovery words belong')) setView('mismatch');
      else setError(message);
    } finally {
      setBusy(false);
    }
  };

  if (view === 'restored') {
    return (
      <Screen header footer={<Button title="Continue" onPress={() => router.back()} />}>
        <Hero icon="check" title="Wallet restored">
          {expected
            ? 'The restored address matches your enrolled wallet on this device.'
            : 'Your wallet is on this phone again.'}
        </Hero>
        <Notice>Return to your task. Eligibility and fees are checked again before you sign.</Notice>
      </Screen>
    );
  }

  if (view === 'mismatch') {
    return (
      <Screen header footer={<Button title="Try again" onPress={() => setView('form')} />}>
        <Hero icon="danger" tone="danger" title="Wallet address doesn't match">
          These words belong to a different wallet. Nothing was changed. Restore the enrolled wallet to continue.
        </Hero>
        <Details rows={[{ label: 'Enrolled address', value: expected ?? '—', mono: true }]} />
      </Screen>
    );
  }

  return (
    <Screen
      header
      title="Restore enrolled wallet"
      subtitle="Enter your twelve recovery words in order. They stay on this phone."
      footer={
        <Button
          title="Restore wallet"
          loading={busy}
          disabled={!!unavailable || words.some((w) => !w.trim())}
          onPress={restore}
        />
      }>
      {unavailable ? <Notice tone="warning">{unavailable}</Notice> : null}
      {error ? <Notice tone="danger">{error}</Notice> : null}
      {expected ? <Details rows={[{ label: 'Enrolled address', value: expected, mono: true }]} /> : null}
      <View style={styles.grid}>
        {words.map((word, i) => (
          <View key={i} style={styles.cell}>
            <Field
              label={`Word ${i + 1}`}
              value={word}
              onChangeText={(text) => setWords((current) => current.map((w, j) => (j === i ? text : w)))}
              secureTextEntry
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="off"
              importantForAutofill="no"
            />
          </View>
        ))}
      </View>
      <Body muted>Fundora cannot recover these words. Staff can only help with your app sign-in.</Body>
    </Screen>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  cell: { width: '45%', flexGrow: 1 },
});
