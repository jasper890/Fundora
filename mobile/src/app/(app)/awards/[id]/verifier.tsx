// Screen 27, the choosing half: pick the replacement, then review and sign it on the sign route.
import { router, Stack, useLocalSearchParams, type Href } from 'expo-router';
import { useState } from 'react';

import { Body, Button, Card, Details, Heading, ListRow, Loading, Notice, Pill, Screen } from '@/components/ui';
import { useAward } from '@/hooks/use-awards';
import { formatDeadline, isPast } from '@/lib/format/date';

export default function ReplaceVerifierScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, error, isPending, isRefetching, refetch } = useAward(id);
  const [selected, setSelected] = useState<string | null>(null);

  if (isPending) return <Loading />;
  const back = <Button title="Back" variant="link" onPress={() => router.back()} />;
  if (!data) {
    return (
      <Screen header title="Replace verifier" footer={back}>
        <Notice tone="danger">{error?.message ?? 'Award not found.'}</Notice>
      </Screen>
    );
  }

  const { award, program } = data;
  const sponsor = award.my_roles.includes('SPONSOR');
  const blocked = !sponsor
    ? 'Only the sponsor can replace the verifier.'
    : !award.last_confirmed_ledger || ['PAID', 'REFUNDED', 'CANCELLED'].includes(award.status)
      ? 'The verifier can be replaced only on a deployed award that is not closed.'
      : isPast(program.review_deadline)
        ? 'The review cutoff has passed, so the verifier can no longer be replaced.'
        : award.unresolved_operation
          ? 'Another transaction on this award is still unresolved.'
          : null;
  const candidates = award.replacement_candidates;
  const chosen = candidates.find((c) => c.member_id === selected);

  return (
    <Screen
      header
      title="Replace verifier"
      subtitle="The replacement must be confirmed before the review cutoff."
      refreshing={isRefetching}
      onRefresh={refetch}
      footer={
        <>
          {award.my_open_operation ? (
            <Button
              title="Check my open transaction"
              arrow
              onPress={() => router.push({ pathname: '/awards/[id]/sign', params: { id } })}
            />
          ) : blocked ? null : (
            <Button
              title="Review replacement"
              arrow
              disabled={!chosen}
              onPress={() =>
                router.push(`/awards/${id}/sign?action=REPLACE_VERIFIER&member=${chosen!.member_id}` as Href)
              }
            />
          )}
          {back}
        </>
      }>
      <Stack.Screen options={{ title: program.title }} />
      {blocked ? <Notice tone="warning">{blocked}</Notice> : null}

      <Heading>Current verifier</Heading>
      <Details
        rows={[
          {
            label: award.parties?.verifier.username ?? 'Verifier',
            value: award.verifier_member.public_wallet,
            mono: true,
          },
        ]}
      />

      {sponsor ? <Heading>New verifier</Heading> : null}
      {sponsor && candidates.length === 0 ? (
        <Card>
          <Body>No other active verifier is in this project yet. Invite one first.</Body>
          <Button
            title="Invite a verifier"
            variant="secondary"
            onPress={() => router.push(`/programs/${program.id}/invites` as Href)}
          />
        </Card>
      ) : null}
      {candidates.map((candidate) => (
        <Card key={candidate.member_id} tinted={candidate.member_id === selected}>
          <ListRow
            icon="person"
            title={candidate.username}
            subtitle="Active verifier in this project"
            chip={candidate.member_id === selected ? <Pill label="Selected" tone="success" /> : undefined}
          />
          <Body mono>{candidate.public_wallet}</Body>
          <Button
            title={candidate.member_id === selected ? 'Selected' : 'Select'}
            label={`Select ${candidate.username} as the new verifier`}
            variant="secondary"
            compact
            onPress={() => setSelected(candidate.member_id)}
          />
        </Card>
      ))}

      <Heading>Key dates</Heading>
      <Details
        inline
        rows={[
          { label: 'Claim cutoff', value: formatDeadline(program.claim_deadline) },
          { label: 'Review cutoff', value: formatDeadline(program.review_deadline) },
          { label: 'Payout cutoff', value: formatDeadline(program.payout_deadline) },
        ]}
      />
      <Card>
        <Heading flush>After confirmation</Heading>
        <Body>
          Prior approval clears and the former verifier’s hold is cleared. A sponsor hold is kept. An approved or rejected
          award returns to Submitted.
        </Body>
      </Card>
    </Screen>
  );
}
