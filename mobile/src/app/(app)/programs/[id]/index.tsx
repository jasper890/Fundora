import { useQueryClient } from '@tanstack/react-query';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';

import {
  Banner,
  Body,
  Button,
  Card,
  Details,
  Heading,
  ListRow,
  Loading,
  Notice,
  ProjectSummary,
  Row,
  Screen,
} from '@/components/ui';
import { useAwards } from '@/hooks/use-awards';
import { api } from '@/lib/api/client';
import { createdSchema } from '@/lib/api/schemas';
import { formatTestnetXlm } from '@/lib/format/amount';
import { formatDeadline } from '@/lib/format/date';
import { AwardCard } from '@/screens/award-card';
import { DraftAward } from '@/screens/projects/draft-award';
import { back, Unavailable } from '@/screens/projects/parts';
import { usePrograms } from '@/screens/projects/queries';

export default function ProgramScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const queryClient = useQueryClient();
  const programs = usePrograms();
  const awards = useAwards();
  const [selected, setSelected] = useState<string>();
  const [creating, setCreating] = useState<string>();
  const [error, setError] = useState<string>();

  if (programs.isPending || awards.isPending) return <Loading />;
  const refresh = () => {
    programs.refetch();
    awards.refetch();
  };
  if (!programs.data || !awards.data) {
    return (
      <Screen header title="Project" footer={<Button title="Try again" onPress={refresh} />}>
        <Notice tone="danger">{(programs.error ?? awards.error)?.message ?? 'Could not load this project.'}</Notice>
      </Screen>
    );
  }
  const program = programs.data.programs.find((p) => p.id === id);
  if (!program) return <Unavailable />;

  const sponsor = program.my_role === 'SPONSOR';
  const amount = awards.data.amount_base_units;
  const list = awards.data.awards.filter((a) => a.program_id === id);
  const isDraft = (a: (typeof list)[number]) => sponsor && !a.last_confirmed_ledger && a.status === 'CREATED';
  const draft = list.find((a) => a.id === selected && isDraft(a));
  if (draft) {
    return (
      <DraftAward
        program={program}
        award={draft}
        amount={amount}
        onClose={() => setSelected(undefined)}
        onRefresh={refresh}
      />
    );
  }

  const members = program.members.filter((m) => m.active && m.public_wallet);
  const hasVerifier = members.some((m) => m.role === 'VERIFIER');
  const waiting = sponsor
    ? members.filter((m) => m.role === 'RECIPIENT' && !list.some((a) => a.recipient_member.user_id === m.user_id))
    : [];
  const full = program.award_count >= program.award_limit;
  const username = (userId: string) => program.members.find((m) => m.user_id === userId)?.username ?? 'Recipient';
  const sponsorName = program.members.find((m) => m.role === 'SPONSOR')?.username;

  const create = async (userId: string, publicWallet: string) => {
    setError(undefined);
    setCreating(userId);
    try {
      const created = await api(`/api/v1/programs/${id}/awards`, createdSchema, {
        method: 'POST',
        body: { recipient_user_id: userId, recipient_wallet: publicWallet },
      });
      await Promise.all(
        ['awards', 'programs'].map((key) => queryClient.invalidateQueries({ queryKey: [key] })),
      );
      setSelected(created.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong.');
    } finally {
      setCreating(undefined);
    }
  };

  return (
    <Screen
      header
      title="Project overview"
      refreshing={programs.isRefetching || awards.isRefetching}
      onRefresh={refresh}
      footer={
        <>
          {sponsor ? (
            <Button title="Invitations" arrow onPress={() => router.push(`/programs/${id}/invites`)} />
          ) : null}
          <Button title="Back" variant="link" onPress={back} />
        </>
      }>
      <Stack.Screen options={{ title: program.title }} />
      {sponsor && !hasVerifier ? <Banner title="Draft · waiting for a verifier" /> : null}
      <ProjectSummary
        title={program.title}
        subtitle={sponsorName}
        detail={`${program.award_count} of ${program.award_limit} awards · ${formatTestnetXlm(amount)} each`}
      />
      {error ? <Notice tone="danger">{error}</Notice> : null}

      {waiting.length > 0 ? <Heading>Ready for an award</Heading> : null}
      {waiting.map((m) => (
        <Card key={m.id}>
          <Row label={m.username} value={m.public_wallet!} mono />
          <Button
            title="Create award"
            label={`Create award for ${m.username}`}
            loading={creating === m.user_id}
            disabled={!hasVerifier || full || !!creating}
            onPress={() => create(m.user_id, m.public_wallet!)}
          />
        </Card>
      ))}
      {waiting.length > 0 && !hasVerifier ? (
        <Notice tone="warning">Invite a verifier first. An award needs an appointed verifier.</Notice>
      ) : null}
      {waiting.length > 0 && full ? <Notice tone="warning">This project has reached its award limit.</Notice> : null}

      <Heading>Awards</Heading>
      {list.length === 0 ? (
        <Notice>
          {sponsor && waiting.length === 0
            ? 'No awards yet. Invite a recipient; their award can be created once their wallet is linked.'
            : 'No awards yet.'}
        </Notice>
      ) : null}
      {list.map((a) =>
        isDraft(a) ? (
          <ListRow
            key={a.id}
            icon="pending"
            title={`Draft award · ${username(a.recipient_member.user_id)}`}
            subtitle="Not deployed. Check readiness and terms."
            onPress={() => setSelected(a.id)}
          />
        ) : (
          <AwardCard key={a.id} award={a} subtitle={sponsor ? a.recipient_username : program.title} />
        ),
      )}

      <Heading>Requirement</Heading>
      <Body>{program.requirements_text}</Body>
      <Details
        rows={[
          { label: 'Claim cutoff', value: formatDeadline(program.claim_deadline) },
          { label: 'Review cutoff', value: formatDeadline(program.review_deadline) },
          { label: 'Payout cutoff', value: formatDeadline(program.payout_deadline) },
        ]}
      />
    </Screen>
  );
}
