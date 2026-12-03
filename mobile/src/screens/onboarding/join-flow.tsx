import { router, type Href } from 'expo-router';
import { useEffect, useRef, useState } from 'react';

import { Banner, Body, Button, Details, Field, Hero, Notice, ProjectSummary, Screen } from '@/components/ui';
import { useSession } from '@/hooks/use-session';
import { api, ApiError } from '@/lib/api/client';
import { invitePreviewSchema, redeemSchema, type InvitePreview } from '@/lib/api/schemas';
import { AuthBar } from '@/screens/onboarding/auth-bar';
import { confirmSignOut } from '@/screens/onboarding/sign-out';

/**
 * Invite code, invitation, accept. `signedIn` is /invite/new inside the app;
 * otherwise this is /join, where accepting also creates the account.
 */
export function JoinFlow({ signedIn = false }: { signedIn?: boolean }) {
  const { adopt, signOut } = useSession();
  const [code, setCode] = useState('');
  const [invite, setInvite] = useState<InvitePreview | null>(null);
  const [view, setView] = useState<'code' | 'invite' | 'expired' | 'other' | 'done'>('code');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // A new account flips the session, which removes this signed-out screen; go on to the wallet once it has gone.
  const next = useRef<Href | null>(null);
  useEffect(
    () => () => {
      if (next.current) router.push(next.current);
    },
    [],
  );

  const run = async (task: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await task();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong.');
    } finally {
      setBusy(false);
    }
  };

  const check = () =>
    run(async () => {
      const found = await api('/api/v1/invites/preview', invitePreviewSchema, {
        method: 'POST',
        auth: false,
        body: { code: code.trim() },
      });
      setInvite(found);
      setView(found.status === 'expired' ? 'expired' : 'invite');
    });

  const accept = () =>
    run(async () => {
      let result;
      try {
        result = await api('/api/v1/invites/redeem', redeemSchema, {
          method: 'POST',
          auth: signedIn,
          body: signedIn ? { code: code.trim() } : { code: code.trim(), username: username.trim(), password },
        });
      } catch (e) {
        // The preview found the code, so a signed-in refusal means it belongs to someone else.
        if (signedIn && e instanceof ApiError && e.code === 'INVALID_CODE') return setView('other');
        throw e;
      }
      const wallet: Href = `/onboarding/wallet?invite=${result.invite_id}`;
      if (signedIn) {
        if (invite?.status === 'active' || invite?.status === 'awaiting_staff') setView('done');
        else router.replace(wallet);
        return;
      }
      const { access_token, refresh_token, expires_at } = result;
      if (!access_token || !refresh_token || !expires_at) throw new Error('Mobile sign-in is not enabled on this server.');
      next.current = wallet;
      try {
        await adopt({ access_token, refresh_token, expires_at });
      } catch {
        next.current = null;
        throw new Error('Your account was created. Sign in, then enter this code again under Account.');
      }
    });

  const restart = () => {
    setInvite(null);
    setCode('');
    setError(null);
    setView('code');
  };

  const chrome = signedIn ? { header: true } : { top: <AuthBar /> };
  const problem = error ? <Notice tone="danger">{error}</Notice> : null;

  if (view === 'expired') {
    return (
      <Screen {...chrome} footer={<Button title="Enter another code" onPress={restart} />}>
        <Hero icon="note" tone="danger" title="Invitation expired" />
        <Notice>Ask the sponsor to send you a new invite code.</Notice>
      </Screen>
    );
  }

  if (view === 'other') {
    return (
      <Screen
        {...chrome}
        footer={
          <>
            <Button title="Sign out and switch account" onPress={() => confirmSignOut(() => void signOut())} />
            <Button title="Enter another code" variant="link" onPress={restart} />
          </>
        }>
        <Hero icon="person" tone="warning" title="This invitation is for another account">
          Another account accepted it, or it is already complete. If it was yours, check your projects.
        </Hero>
      </Screen>
    );
  }

  if (view === 'done') {
    const waiting = invite?.status === 'awaiting_staff';
    return (
      <Screen {...chrome} footer={<Button title="Go to projects" onPress={() => router.dismissTo('/')} />}>
        <Hero
          icon={waiting ? 'pending' : 'check'}
          tone={waiting ? 'warning' : 'success'}
          title={waiting ? 'Waiting for staff confirmation' : 'You already joined'}>
          {waiting
            ? 'Your wallet ownership is proven. Fundora staff must confirm your verifier appointment.'
            : 'This invitation is complete for your account.'}
        </Hero>
      </Screen>
    );
  }

  if (view === 'code' || !invite) {
    return (
      <Screen
        {...chrome}
        title={signedIn ? 'Enter your invite code' : 'Join Fundora'}
        subtitle="A project sponsor gives you a one-time invite code."
        footer={
          <>
            <Button title="Check code" onPress={check} loading={busy} disabled={!code.trim()} />
            {signedIn ? null : (
              <Button title="Already have an account? Sign in" variant="link" onPress={() => router.push('/sign-in')} />
            )}
          </>
        }>
        {problem}
        <Field
          label="Invite code"
          value={code}
          onChangeText={setCode}
          autoCapitalize="characters"
          autoCorrect={false}
          autoComplete="off"
          maxLength={64}
          returnKeyType="go"
          onSubmitEditing={() => code.trim() && !busy && check()}
        />
        <Notice>Accounts are created by invitation only. The code works for one person.</Notice>
      </Screen>
    );
  }

  const pending = invite.status === 'pending';
  const verifier = invite.role === 'VERIFIER';
  const creating = !signedIn && pending;
  return (
    <Screen
      {...chrome}
      title={pending ? (verifier ? 'Join as verifier' : 'Join as recipient') : 'Invitation already accepted'}
      footer={
        <>
          {creating ? (
            <Button
              title="Accept and create account"
              onPress={accept}
              loading={busy}
              disabled={!username.trim() || password.length < 8}
            />
          ) : signedIn ? (
            <Button
              title={pending ? 'Accept invitation' : invite.status === 'redeemed' ? 'Continue wallet setup' : 'Check my invitation'}
              onPress={accept}
              loading={busy}
            />
          ) : (
            <Button title="Sign in" onPress={() => router.push('/sign-in')} />
          )}
          <Button title="Use a different code" variant="link" onPress={restart} />
        </>
      }>
      <Banner title={pending ? 'Invitation' : 'Membership accepted'} />
      <ProjectSummary title={invite.program_title} subtitle={invite.sponsor_name} />
      <Details
        rows={[
          { label: 'Invited role', value: verifier ? 'Independent verifier' : 'Recipient' },
          { label: 'Sponsor', value: invite.sponsor_name },
        ]}
      />
      <Body>
        {!pending
          ? signedIn
            ? 'Continue your existing wallet setup for this project.'
            : 'Sign in with the account that accepted it, then enter this code again under Account.'
          : verifier
            ? 'Accept the role and complete wallet setup. Staff verifies the independent appointment.'
            : 'Accept this project role, then set up your wallet.'}
      </Body>
      {problem}
      {creating ? (
        <>
          <Body muted>Choose a username and password. Already have an account? Sign in, then enter this code under Account.</Body>
          <Field
            label="Username"
            value={username}
            onChangeText={setUsername}
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="username-new"
            textContentType="username"
            maxLength={64}
          />
          <Field
            label="Password (at least 8 characters)"
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            autoComplete="new-password"
            textContentType="newPassword"
            maxLength={128}
          />
        </>
      ) : null}
    </Screen>
  );
}
