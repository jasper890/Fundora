import { router } from 'expo-router';
import { useState } from 'react';

import { Button, Field, Hero, Notice, Screen } from '@/components/ui';
import { api } from '@/lib/api/client';
import { recoveredSchema } from '@/lib/api/schemas';
import { AuthBar } from '@/screens/onboarding/auth-bar';

const toSignIn = () => router.dismissTo('/sign-in');

export default function RecoverScreen() {
  const [username, setUsername] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const ready = !!username.trim() && !!code.trim() && password.length >= 8;

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await api('/api/v1/session/recover', recoveredSchema, {
        method: 'POST',
        auth: false,
        body: { username: username.trim(), code: code.trim(), new_password: password },
      });
      setPassword('');
      setCode('');
      setDone(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not reset the password.');
    } finally {
      setBusy(false);
    }
  };

  if (done) {
    return (
      <Screen top={<AuthBar />} footer={<Button title="Sign in" onPress={toSignIn} />}>
        <Hero icon="check" title="Password changed">
          Sign in with your new password.
        </Hero>
      </Screen>
    );
  }

  return (
    <Screen
      top={<AuthBar />}
      title="Recover app account"
      subtitle="Ask Fundora staff for a reset code. It works once and expires after 24 hours."
      footer={
        <>
          <Button title="Set new password" onPress={submit} loading={busy} disabled={!ready} />
          <Button title="Back to sign in" variant="link" onPress={toSignIn} />
        </>
      }>
      {error ? <Notice tone="danger">{error}</Notice> : null}
      <Field
        label="Username"
        value={username}
        onChangeText={setUsername}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="username"
        textContentType="username"
        maxLength={150}
      />
      <Field
        label="Reset code"
        value={code}
        onChangeText={setCode}
        autoCapitalize="characters"
        autoCorrect={false}
        autoComplete="off"
        maxLength={64}
      />
      <Field
        label="New password (at least 8 characters)"
        value={password}
        onChangeText={setPassword}
        secureTextEntry
        autoComplete="new-password"
        textContentType="newPassword"
        maxLength={128}
      />
      <Notice>This recovers your app sign-in only. Signing still needs your wallet on this phone.</Notice>
    </Screen>
  );
}
