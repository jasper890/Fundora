import { DateTimePicker } from '@expo/ui/community/datetime-picker';
import { useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';

import { AmountCard, Banner, Body, Button, Card, Field, Heading, ListRow, Loading, Notice, Screen } from '@/components/ui';
import { useAwards } from '@/hooks/use-awards';
import { useSession } from '@/hooks/use-session';
import { api, ApiError } from '@/lib/api/client';
import { challengeSchema, createdSchema } from '@/lib/api/schemas';
import { formatTestnetXlm } from '@/lib/format/amount';
import { formatDeadline, isPast } from '@/lib/format/date';
import { signChallenge } from '@/lib/wallet/wallet';
import { combineDateTime, deadlineError } from '@/screens/projects/labels';
import { back, Unavailable } from '@/screens/projects/parts';
import { usePrograms } from '@/screens/projects/queries';
import { useWalletAddress } from '@/screens/wallet-card';

const CUTOFFS = [
  ['claim', 'Claim cutoff'],
  ['review', 'Review cutoff'],
  ['payout', 'Payout cutoff'],
] as const;
type Cutoff = (typeof CUTOFFS)[number][0];

export default function NewProgramScreen() {
  const queryClient = useQueryClient();
  const { user, reload } = useSession();
  const programs = usePrograms();
  const awards = useAwards();
  const wallet = useWalletAddress();
  const [title, setTitle] = useState('');
  const [requirements, setRequirements] = useState('');
  const [verifier, setVerifier] = useState<string>();
  const [dates, setDates] = useState<Partial<Record<Cutoff, Date>>>({});
  const [picking, setPicking] = useState<{ cutoff: Cutoff; day?: Date } | null>(null);
  const [challenge, setChallenge] = useState<{ message: string; expires_at: string; wallet: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  if (programs.isPending || wallet.isPending) return <Loading />;
  if (!programs.data) {
    return (
      <Screen header title="Create project" footer={<Button title="Try again" onPress={() => programs.refetch()} />}>
        <Notice tone="danger">{programs.error?.message ?? 'Could not load your projects.'}</Notice>
      </Screen>
    );
  }

  const sponsored = programs.data.programs.filter((p) => p.my_role === 'SPONSOR');
  const first = sponsored.length === 0;
  if (first && !user?.can_create_program) {
    return <Unavailable title="Create project" message="Staff must enable this account before it can create a project." />;
  }
  const verifiers = [
    ...new Map(
      sponsored
        .flatMap((p) => p.members)
        .filter((m) => m.role === 'VERIFIER' && m.active && m.public_wallet)
        .map((m) => [m.user_id, m]),
    ).values(),
  ];

  const problem =
    !title.trim() || !requirements.trim()
      ? 'Enter a project name and the completion requirements.'
      : deadlineError(dates.claim, dates.review, dates.payout);

  const run = async (task: () => Promise<void>) => {
    setError(undefined);
    setBusy(true);
    try {
      await task();
    } catch (e) {
      // A refused signature burns the challenge: the next try needs a new message.
      if (e instanceof ApiError && e.code === 'INVALID_PROOF') setChallenge(null);
      setError(e instanceof Error ? e.message : 'Something went wrong.');
    } finally {
      setBusy(false);
    }
  };

  const requestChallenge = () =>
    run(async () => {
      if (problem) throw new Error(problem);
      const address = wallet.data!;
      const next = await api('/api/v1/programs/wallet-challenge', challengeSchema, {
        method: 'POST',
        body: { public_wallet: address },
      });
      setChallenge({ ...next, wallet: address });
    });

  const save = () =>
    run(async () => {
      if (problem) throw new Error(problem);
      let proof = {};
      if (first) {
        if (!challenge || isPast(challenge.expires_at)) {
          setChallenge(null);
          throw new Error('The wallet message expired. Request a new one.');
        }
        const signed = await signChallenge(challenge.message);
        if (signed.address !== challenge.wallet) {
          setChallenge(null);
          throw new Error('The wallet on this phone changed. Request a new message.');
        }
        proof = { sponsor_wallet: signed.address, signature: signed.signature };
      }
      const { id } = await api('/api/v1/programs', createdSchema, {
        method: 'POST',
        body: {
          title: title.trim(),
          requirements_text: requirements.trim(),
          claim_deadline: dates.claim!.toISOString(),
          review_deadline: dates.review!.toISOString(),
          payout_deadline: dates.payout!.toISOString(),
          ...(verifier ? { verifier_member_id: verifier } : {}),
          ...proof,
        },
      });
      // The project is saved: a failed re-read must not look like a failed save.
      await Promise.all([queryClient.invalidateQueries({ queryKey: ['programs'] }), reload()]).catch(() => undefined);
      router.replace(`/programs/${id}/invites`);
    });

  const noWallet = first && !wallet.data;

  return (
    <Screen
      header
      title="Create project"
      footer={
        <>
          {noWallet ? (
            <Button title="Set up your wallet" arrow onPress={() => router.push('/wallet')} />
          ) : first && !challenge ? (
            <Button title="Review wallet message" arrow loading={busy} onPress={requestChallenge} />
          ) : (
            <Button title={first ? 'Sign and save draft' : 'Save draft'} arrow loading={busy} onPress={save} />
          )}
          <Button title="Back" variant="link" disabled={busy} onPress={back} />
        </>
      }>
      <Banner title="Draft" />
      {awards.data ? (
        <AmountCard
          label="Planned award"
          amount={formatTestnetXlm(awards.data.amount_base_units)}
          caption="Stellar Testnet"
        />
      ) : null}
      <Field label="Project" value={title} onChangeText={setTitle} maxLength={160} />
      <Field
        label="Completion requirements"
        value={requirements}
        onChangeText={setRequirements}
        multiline
        maxLength={4000}
        max={4000}
      />
      {CUTOFFS.map(([cutoff, label]) => (
        <ListRow
          key={cutoff}
          icon="pending"
          title={label}
          subtitle={dates[cutoff] ? formatDeadline(dates[cutoff].toISOString()) : 'Choose date and time'}
          onPress={() => setPicking({ cutoff })}
        />
      ))}
      {picking ? (
        <DateTimePicker
          key={`${picking.cutoff}-${picking.day ? 'time' : 'date'}`}
          mode={picking.day ? 'time' : 'date'}
          presentation="dialog"
          is24Hour
          value={picking.day ?? dates[picking.cutoff] ?? new Date(new Date().setHours(17, 0, 0, 0))}
          minimumDate={picking.day ? undefined : new Date()}
          onDismiss={() => setPicking(null)}
          onValueChange={(_, chosen) => {
            if (!picking.day) {
              setPicking({ cutoff: picking.cutoff, day: combineDateTime(chosen, new Date(new Date().setHours(17, 0))) });
              return;
            }
            setDates({ ...dates, [picking.cutoff]: combineDateTime(picking.day, chosen) });
            setPicking(null);
          }}
        />
      ) : null}

      {verifiers.length > 0 ? <Heading>Independent verifier</Heading> : null}
      {verifiers.length > 0 ? (
        <ListRow
          title="Invite a verifier later"
          value={verifier ? undefined : 'Selected'}
          onPress={() => setVerifier(undefined)}
        />
      ) : null}
      {verifiers.map((m) => (
        <ListRow
          key={m.id}
          title={m.username}
          subtitle={m.public_wallet ?? undefined}
          value={verifier === m.id ? 'Selected' : undefined}
          onPress={() => setVerifier(m.id)}
        />
      ))}

      {noWallet ? (
        <Notice tone="warning">Your first project needs a wallet on this phone. Create or restore one first.</Notice>
      ) : null}
      {first && challenge ? (
        <Card>
          <Heading flush>Message you will sign</Heading>
          <Body mono>{challenge.message}</Body>
          <Body muted>Proves you own this wallet. It moves no funds. Expires {formatDeadline(challenge.expires_at)}.</Body>
          <Body mono>{challenge.wallet}</Body>
        </Card>
      ) : null}
      {error ? <Notice tone="danger">{error}</Notice> : null}
      <Body>Save the draft before inviting participants.</Body>
    </Screen>
  );
}
