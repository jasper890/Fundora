import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { Alert } from 'react-native';

import { Banner, Body, Button, Details, Field, Notice, Screen } from '@/components/ui';
import { api } from '@/lib/api/client';
import { anyOk } from '@/lib/api/schemas';
import { accountError } from '@/screens/staff/api';

export default function EnableSponsorScreen() {
  const [username, setUsername] = useState('');
  const [enabled, setEnabled] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const name = username.trim().toLowerCase();

  const enable = async (account: string) => {
    setBusy(true);
    setError(null);
    try {
      await api('/api/v1/staff/sponsors', anyOk, { method: 'POST', body: { username: account } });
      setEnabled(account);
      setUsername('');
    } catch (e) {
      setError(accountError(e));
    } finally {
      setBusy(false);
    }
  };

  // The grant is on the account only: the sponsor has no wallet on record until their first project.
  const confirm = () =>
    Alert.alert(
      'Enable this sponsor?',
      `Account: ${name}\nWallet: none is linked by this step. They prove their own wallet when they create their first project.\n\nThis app cannot undo it.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Enable sponsor access', onPress: () => void enable(name) },
      ],
    );

  return (
    <Screen
      header
      title="Enable first sponsor"
      footer={
        <>
          <Button title="Enable sponsor access" arrow onPress={confirm} loading={busy} disabled={!name} />
          <Button title="Back" variant="link" onPress={() => router.back()} />
        </>
      }>
      <Stack.Screen options={{ title: 'Fundora support' }} />
      {enabled ? <Banner tone="success" title={`Project creation enabled for ${enabled}`} /> : <Banner title="Staff permission" />}
      {error ? <Notice tone="danger">{error}</Notice> : null}
      <Field
        label="Account username"
        value={username}
        onChangeText={(text) => {
          setUsername(text);
          setEnabled(null);
          setError(null);
        }}
        editable={!busy}
        autoCapitalize="none"
        autoCorrect={false}
      />
      <Details
        rows={[
          { label: 'Account', value: name || enabled || 'Not entered yet' },
          { label: 'App permission', value: 'Sponsor' },
          { label: 'Wallet', value: 'None linked by this step' },
        ]}
      />
      <Body>Enable project creation for this app account.</Body>
    </Screen>
  );
}
