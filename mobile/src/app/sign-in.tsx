import { router } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useState } from 'react';

import { Button, Field, Notice, Screen } from '@/components/ui';
import { useSession } from '@/hooks/use-session';
import { config } from '@/lib/config';
import { AuthBar } from '@/screens/onboarding/auth-bar';

export default function SignInScreen() {
  const { signIn } = useSession();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [needsSetup, setNeedsSetup] = useState(false);

  const submit = async () => {
    setBusy(true);
    setError(null);
    setNeedsSetup(false);
    try {
      if ((await signIn(username, password)) === 'password-change-required') setNeedsSetup(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not sign in.');
    } finally {
      setBusy(false);
      setPassword('');
    }
  };

  return (
    <Screen
      top={<AuthBar />}
      title="Sign in"
      subtitle="Use your Fundora username and password."
      footer={
        <>
          <Button title="Sign in" onPress={submit} loading={busy} disabled={!username.trim() || !password} />
          <Button title="Have an invite code? Join" variant="link" onPress={() => router.push('/join')} />
        </>
      }>
      {error ? <Notice tone="danger">{error}</Notice> : null}
      {needsSetup ? (
        <>
          <Notice tone="warning">
            Your account needs a new password before first use. Finish setup on the Fundora website, then sign in here.
          </Notice>
          <Button
            title="Finish setup on the web"
            variant="secondary"
            onPress={() => WebBrowser.openBrowserAsync(`${config.webBaseUrl}/login`)}
          />
        </>
      ) : null}
      <Field
        label="Username"
        value={username}
        onChangeText={setUsername}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="username"
        textContentType="username"
        returnKeyType="next"
      />
      <Field
        label="Password"
        value={password}
        onChangeText={setPassword}
        secureTextEntry
        autoComplete="current-password"
        textContentType="password"
        returnKeyType="go"
        onSubmitEditing={() => username.trim() && password && !busy && submit()}
      />
      <Button title="Forgot password?" variant="link" onPress={() => router.push('/recover')} />
    </Screen>
  );
}
