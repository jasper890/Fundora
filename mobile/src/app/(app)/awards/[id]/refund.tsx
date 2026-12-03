// Screens 28, 51A and REFUND-ESCALATE. The checks here are for reading; the server and the contract decide. The
// refund itself is reviewed and signed on the sign route (29).
import { router, Stack, useLocalSearchParams, type Href } from 'expo-router';
import { useRef, useState } from 'react';

import { Banner, Button, Checklist, Details, Field, Loading, Notice, ProjectSummary, Screen } from '@/components/ui';
import { useAward } from '@/hooks/use-awards';
import { api } from '@/lib/api/client';
import { caseSchema } from '@/lib/api/schemas';
import { formatTestnetXlm } from '@/lib/format/amount';
import { formatDeadline } from '@/lib/format/date';
import { awardStatus } from '@/lib/format/status';
import { refundChecks } from '@/screens/sign/rules';

export default function RefundScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, error, isPending, isRefetching, refetch } = useAward(id);
  const [now, setNow] = useState(() => Date.now());
  const [escalating, setEscalating] = useState(false);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const sending = useRef(false);

  if (isPending) return <Loading />;
  const back = <Button title="Back to project" variant="link" onPress={() => router.back()} />;
  if (!data) {
    return (
      <Screen header title="Refund" footer={back}>
        <Notice tone="danger">{error?.message ?? 'Award not found.'}</Notice>
      </Screen>
    );
  }

  const { award, program } = data;
  const checks = refundChecks(data, now);
  const [sponsor, passed, unpaid] = checks.map((check) => check.ok);
  const eligible = checks.every((check) => check.ok);
  const canEscalate = sponsor && passed && unpaid;
  const amount = formatTestnetXlm(data.amount_base_units);
  const refresh = () => {
    setNow(Date.now());
    void refetch();
  };

  const send = async () => {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setFailure(null);
    try {
      const created = await api('/api/v1/cases', caseSchema, {
        method: 'POST',
        body: { award_id: id, kind: 'REFUND_ESCALATION', note: note.trim() },
      });
      router.replace(`/cases/${created.id}` as Href);
    } catch (e) {
      setFailure(e instanceof Error ? e.message : 'Could not send. Try again.');
      sending.current = false;
      setBusy(false);
    }
  };

  if (escalating && canEscalate) {
    return (
      <Screen
        header
        title="Refund needs review"
        subtitle={program.title}
        footer={
          <>
            <Button title="Request support" loading={busy} disabled={!note.trim() || note.length > 2000} onPress={send} />
            <Button title="Back" variant="link" disabled={busy} onPress={() => setEscalating(false)} />
          </>
        }>
        <Stack.Screen options={{ title: program.title }} />
        <Details
          rows={[
            { label: 'Time on this phone', value: formatDeadline(new Date(now).toISOString()) },
            { label: 'Payout cutoff', value: formatDeadline(program.payout_deadline) },
            { label: 'Escrow', value: amount },
            { label: 'Original sponsor wallet', value: award.sponsor_member.public_wallet, mono: true },
          ]}
        />
        <Field label="What should staff look at?" value={note} onChangeText={setNote} multiline max={2000} />
        <Notice>
          This opens a case for staff. Staff cannot move funds. A refund can be signed only once the award is eligible.
        </Notice>
        {failure ? <Notice tone="danger">{failure}</Notice> : null}
      </Screen>
    );
  }

  return (
    <Screen
      header
      title={passed ? 'Refund eligibility check' : 'Payout cutoff not passed'}
      refreshing={isRefetching}
      onRefresh={refresh}
      footer={
        <>
          {eligible ? (
            <Button
              title="Review refund"
              arrow
              onPress={() => router.push({ pathname: '/awards/[id]/sign', params: { id, action: 'REFUND' } })}
            />
          ) : award.my_open_operation ? (
            <Button
              title="Check the open transaction"
              arrow
              onPress={() => router.push({ pathname: '/awards/[id]/sign', params: { id } })}
            />
          ) : (
            <Button title="Refresh status" loading={isRefetching} onPress={refresh} />
          )}
          {canEscalate ? <Button title="Request review" variant="secondary" onPress={() => setEscalating(true)} /> : null}
          {back}
        </>
      }>
      <Stack.Screen options={{ title: program.title }} />
      <ProjectSummary
        title={program.title}
        subtitle={`Recipient: ${award.recipient_username}`}
        detail={awardStatus(award.status).label}
      />
      <Details
        inline
        rows={[
          { label: 'Award amount', value: amount },
          { label: 'Payout cutoff', value: formatDeadline(program.payout_deadline) },
          { label: 'Time on this phone', value: formatDeadline(new Date(now).toISOString()) },
        ]}
      />
      {passed ? null : <Banner tone="warning" title="Refund becomes available after the cutoff." />}
      <Checklist items={checks.map((check) => ({ label: check.label, state: check.ok ? 'done' : 'failed' }))} />
      <Notice>
        {eligible
          ? 'Holds do not block an expiry refund. Stellar checks the cutoff again when you sign.'
          : canEscalate
            ? 'Refund signing stays unavailable until every check passes. Request a review if something looks wrong.'
            : 'Check again later, or return to the project.'}
      </Notice>
    </Screen>
  );
}
