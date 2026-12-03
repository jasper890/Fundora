import { useQueryClient } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { usePreventScreenCapture } from 'expo-screen-capture';
import { useState } from 'react';

import { Banner, Body, Button, Details, Field, Hero, ListRow, Loading, Notice, Screen } from '@/components/ui';
import { useSession } from '@/hooks/use-session';
import { api, ApiError } from '@/lib/api/client';
import { challengeSchema, walletProofSchema } from '@/lib/api/schemas';
import { formatDeadline, isPast } from '@/lib/format/date';
import { createWallet, deleteWallet, revealRecoveryWords, signChallenge } from '@/lib/wallet/wallet';
import { answersMatch, pickPositions } from '@/screens/onboarding/backup';
import { WordGrid } from '@/screens/onboarding/word-grid';
import { confirmDeleteWallet, linkedProjects, useWalletAddress, walletUnavailable } from '@/screens/wallet-card';

type Step =
  | 'choose'
  | 'explain'
  | 'words'
  | 'check'
  | 'wrong'
  | 'verified'
  | 'no-words'
  | 'proof'
  | 'active'
  | 'awaiting_staff'
  | 'complete'
  | 'expired';

export default function WalletSetupScreen() {
  usePreventScreenCapture('onboarding-wallet'); // recovery words appear here
  const { invite } = useLocalSearchParams<{ invite?: string }>();
  const { user, reload } = useSession();
  const queryClient = useQueryClient();
  const { data: address, isPending } = useWalletAddress();
  const [step, setStep] = useState<Step>('choose');
  // The words live only in this state: never in storage, params, the query cache or logs.
  const [words, setWords] = useState<string[]>([]);
  const [shown, setShown] = useState(false);
  const [seen, setSeen] = useState(false);
  const [positions, setPositions] = useState([2, 6, 10]);
  const [answers, setAnswers] = useState(['', '', '']);
  const [challenge, setChallenge] = useState<{ message: string; expires_at: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (isPending) return <Loading />;

  const run = async (task: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await task();
    } catch (e) {
      const code = e instanceof ApiError ? e.code : '';
      if (code === 'INVITE_EXPIRED') return setStep('expired');
      if (code === 'INVITE_COMPLETE') return setStep('complete');
      setError(e instanceof Error ? e.message : 'Something went wrong.');
    } finally {
      setBusy(false);
    }
  };
  const problem = error ? <Notice tone="danger">{error}</Notice> : null;
  const refreshWallet = () => queryClient.invalidateQueries({ queryKey: ['wallet'] });

  const startBackup = (phrase: string[]) => {
    setWords(phrase);
    setShown(false);
    setSeen(false);
    setStep('explain');
  };

  const create = () =>
    run(async () => {
      const created = await createWallet();
      await refreshWallet();
      startBackup(created.words);
    });

  const backUp = () =>
    run(async () => {
      const phrase = await revealRecoveryWords();
      if (phrase) startBackup(phrase);
      else setStep('no-words');
    });

  const requestChallenge = async () => {
    setChallenge(null);
    setChallenge(
      await api(`/api/v1/invites/${invite}/wallet-challenge`, challengeSchema, {
        method: 'POST',
        body: { public_wallet: address },
      }),
    );
  };

  const startProof = () => {
    setStep('proof');
    void run(requestChallenge);
  };

  const sign = () =>
    run(async () => {
      if (!challenge || isPast(challenge.expires_at)) return requestChallenge();
      const signed = await signChallenge(challenge.message);
      if (signed.address !== address) throw new Error('The wallet on this phone changed. Go back and start again.');
      let result;
      try {
        result = await api(`/api/v1/invites/${invite}/wallet-proof`, walletProofSchema, {
          method: 'POST',
          body: { public_wallet: address, signature: signed.signature },
        });
      } catch (e) {
        // The server burns a challenge on a bad signature.
        if (e instanceof ApiError && e.code === 'INVALID_PROOF') setChallenge(null);
        throw e;
      }
      await reload().catch(() => undefined);
      setStep(result.status);
    });

  const again = () => {
    setShown(false);
    setStep('words');
  };

  if (step === 'explain') {
    return (
      <Screen
        header
        title="Back up your wallet"
        subtitle="Write down your twelve recovery words. You will check three of them before continuing."
        footer={<Button title="Continue" onPress={() => setStep('words')} />}>
        <Notice tone="warning">
          Anyone with these words controls this wallet. Do not photograph them or send them to anyone. Fundora staff never
          ask for them.
        </Notice>
        <Notice>Your recovery words stay on your device.</Notice>
      </Screen>
    );
  }

  if (step === 'words') {
    return (
      <Screen
        header
        title="Save your recovery phrase"
        subtitle="Write all twelve words in order and keep them private. Hide them before continuing."
        footer={
          <>
            <Button
              title={shown ? 'Hide words' : seen ? 'Check my backup' : 'Reveal words'}
              onPress={() => {
                if (shown) return setShown(false);
                if (!seen) {
                  setShown(true);
                  return setSeen(true);
                }
                setAnswers(['', '', '']);
                setStep('check');
              }}
            />
            {seen && !shown ? <Button title="Reveal again" variant="link" onPress={() => setShown(true)} /> : null}
          </>
        }>
        <WordGrid words={words} hidden={!shown} />
      </Screen>
    );
  }

  if (step === 'check') {
    return (
      <Screen
        header
        title="Check your backup"
        subtitle="The phrase stays hidden. All three positions must match."
        footer={
          <>
            <Button
              title="Check backup"
              disabled={answers.some((a) => !a.trim())}
              onPress={() => {
                const ok = answersMatch(words, positions, answers);
                setAnswers(['', '', '']);
                if (ok) setWords([]);
                setStep(ok ? 'verified' : 'wrong');
              }}
            />
            <Button title="See the words again" variant="link" onPress={again} />
          </>
        }>
        {positions.map((position, i) => (
          <Field
            key={position}
            label={`Word #${position + 1}`}
            value={answers[i]}
            onChangeText={(text) => setAnswers((current) => current.map((a, j) => (j === i ? text : a)))}
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="off"
            importantForAutofill="no"
          />
        ))}
      </Screen>
    );
  }

  if (step === 'wrong') {
    return (
      <Screen
        header
        footer={
          <>
            <Button
              title="Try again"
              onPress={() => {
                setPositions(pickPositions());
                setStep('check');
              }}
            />
            <Button title="See the words again" variant="link" onPress={again} />
          </>
        }>
        <Hero icon="danger" tone="danger" title="One word didn't match">
          At least one of the three words was incorrect. Your wallet and invitation are unchanged.
        </Hero>
      </Screen>
    );
  }

  if (step === 'verified') {
    return (
      <Screen
        header
        footer={
          invite ? (
            <Button title="Verify wallet ownership" arrow onPress={startProof} />
          ) : (
            <Button title="Done" onPress={() => router.back()} />
          )
        }>
        <Hero icon="check" title="Backup verified">
          Your backup check passed on this device.
        </Hero>
        {invite ? (
          <Notice>Next, sign a one-use ownership challenge. Wallet activation and fee readiness are checked separately.</Notice>
        ) : null}
      </Screen>
    );
  }

  if (step === 'no-words' && address) {
    return (
      <Screen
        header
        title="No recovery words"
        footer={
          <>
            {invite ? (
              <Button title="Keep it and verify ownership" onPress={startProof} />
            ) : (
              <Button title="Keep this wallet" onPress={() => router.back()} />
            )}
            <Button
              title="Replace this wallet"
              variant="danger"
              loading={busy}
              onPress={() =>
                confirmDeleteWallet(linkedProjects(user, address), true, () =>
                  run(async () => {
                    await deleteWallet();
                    await refreshWallet();
                    await queryClient.invalidateQueries({ queryKey: ['wallet-balance'] });
                    setStep('choose');
                  }),
                )
              }
            />
          </>
        }>
        <Banner tone="warning" title="Created before recovery words existed" />
        <Body>
          This wallet cannot be backed up. If you lose this phone, delete the wallet, or reset fingerprint or face unlock,
          it is gone. It can keep signing until then.
        </Body>
        <Body muted>
          Replacing deletes it so you can create a new wallet with recovery words. The new address will not match awards
          already linked to this one.
        </Body>
        {problem}
      </Screen>
    );
  }

  if (step === 'proof' && address) {
    return (
      <Screen
        header
        title="Verify wallet ownership"
        subtitle="Review the challenge before signing."
        footer={
          <>
            <Button title={challenge ? 'Sign challenge' : 'Get a new challenge'} loading={busy} onPress={sign} />
            <Button title="Cancel" variant="secondary" disabled={busy} onPress={() => setStep('choose')} />
          </>
        }>
        {problem}
        <Details
          inline
          rows={[
            { label: 'Account', value: user?.username ?? '—' },
            { label: 'Network', value: 'Stellar Testnet', chip: 'success' },
            challenge && { label: 'Expires', value: formatDeadline(challenge.expires_at) },
          ]}
        />
        <Details
          rows={[
            { label: 'Address', value: address, mono: true },
            challenge && { label: 'Exact message you sign', value: challenge.message, mono: true },
          ]}
        />
        <Notice>
          This signs a one-use message, not a transaction. No funds move. Expired or reused challenges are rejected.
        </Notice>
      </Screen>
    );
  }

  if (step === 'active' || step === 'complete') {
    return (
      <Screen
        header
        footer={
          <>
            <Button title="Check my wallet" onPress={() => router.dismissTo('/wallet')} />
            <Button title="Go to projects" variant="link" onPress={() => router.dismissTo('/')} />
          </>
        }>
        <Hero icon="check" title={step === 'active' ? 'Wallet verified' : 'Wallet already confirmed'}>
          {step === 'active'
            ? 'You joined the project. Check that your wallet is activated before signing.'
            : 'There is nothing more to sign for this invitation.'}
        </Hero>
      </Screen>
    );
  }

  if (step === 'awaiting_staff') {
    return (
      <Screen header footer={<Button title="Done" onPress={() => router.dismissTo('/')} />}>
        <Hero icon="pending" tone="warning" title="Waiting for staff confirmation">
          Your wallet ownership is proven. Fundora staff must confirm your verifier appointment before you join the
          project.
        </Hero>
      </Screen>
    );
  }

  if (step === 'expired') {
    return (
      <Screen header footer={<Button title="Enter a new code" onPress={() => router.replace('/invite/new')} />}>
        <Hero icon="note" tone="danger" title="Invitation expired" />
        <Notice>Ask the sponsor for a new invite code. Your wallet stays on this phone.</Notice>
      </Screen>
    );
  }

  const unavailable = walletUnavailable();
  return (
    <Screen
      header
      title={address ? 'Your wallet' : 'Set up your wallet'}
      footer={address && invite ? <Button title="Use this wallet" arrow onPress={startProof} /> : undefined}>
      {unavailable ? <Notice tone="warning">{unavailable}</Notice> : null}
      {problem}
      {address ? (
        <Details
          rows={[
            { label: 'Address on this phone', value: address, mono: true },
            { label: 'Network', value: 'Stellar Testnet' },
          ]}
        />
      ) : null}
      {address ? (
        <ListRow icon="key" title="Back up recovery words" subtitle="Unlock to see and check them" onPress={() => !busy && backUp()} />
      ) : (
        <ListRow
          icon="add"
          title="Create wallet"
          subtitle="Start with a new wallet on this device"
          onPress={() => !busy && !unavailable && create()}
        />
      )}
      <ListRow
        icon="restore"
        title="Restore wallet"
        subtitle="Use your existing recovery phrase"
        onPress={() => router.push(invite ? `/onboarding/restore?invite=${invite}` : '/onboarding/restore')}
      />
      <Body muted>
        {invite ? 'Use the wallet for your accepted project role. ' : ''}The wallet belongs to this phone: anyone who signs
        in here uses it.
      </Body>
    </Screen>
  );
}
