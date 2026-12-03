import { useQueryClient } from '@tanstack/react-query';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, Switch, View } from 'react-native';

import { Body, Button, Details, Field, Hero, Loading, Notice, Screen, Tap } from '@/components/ui';
import { Spacing, useTheme } from '@/constants/theme';
import { useAward } from '@/hooks/use-awards';
import { api, ApiError } from '@/lib/api/client';
import { anyOk, casesSchema, caseSchema } from '@/lib/api/schemas';
import { allowedActions, shortDigest } from '@/screens/award/actions';
import { NoteContext, type NoteAction } from '@/screens/award/note-context';
import { BackLink, LoadFailed } from '@/screens/award/parts';

const COPY: Record<
  NoteAction,
  { title: string; field: string; placeholder: string; cta: string; after: string[]; allowed: keyof ReturnType<typeof allowedActions> }
> = {
  APPROVE: {
    title: 'Check the source',
    field: 'Why is this approved?',
    placeholder: 'Your review note',
    cta: 'Save review note',
    after: ['Next you sign the approval with the verifier wallet. The sponsor then releases payment.'],
    allowed: 'approve',
  },
  REQUEST_CHANGES: {
    title: 'Request a correction',
    field: 'Note to recipient',
    placeholder: 'Describe the correction',
    cta: 'Send correction request',
    after: [
      'This note leaves award state, approval and cutoffs as confirmed.',
      'The recipient, sponsor and verifier of this award can read it.',
    ],
    allowed: 'requestChanges',
  },
  REJECT: {
    title: 'Reject revision',
    field: 'Rationale',
    placeholder: 'Enter the reason',
    cta: 'Continue to sign',
    after: ['Prior approval clears after rejection confirms.'],
    allowed: 'reject',
  },
  REOPEN: {
    title: 'Reopen evidence review',
    field: 'Why reopen the review?',
    placeholder: 'Enter the reason',
    cta: 'Continue to sign',
    after: [],
    allowed: 'reopen',
  },
  DISPUTE: {
    title: 'Raise a dispute',
    field: 'Case note',
    placeholder: 'Describe the issue',
    cta: 'Submit case',
    after: [
      'Filing a case does not apply a hold, reopen the award or move funds.',
      'The sponsor, verifier and recipient of this award can read this note. Fundora support staff see it with the award title, not your evidence files.',
    ],
    allowed: 'dispute',
  },
  REFUND_ESCALATION: {
    title: 'Ask about the refund',
    field: 'Your question',
    placeholder: 'Describe the issue',
    cta: 'Send question',
    after: ['Asking does not sign anything or move funds. Fundora support staff see your note and the award title.'],
    allowed: 'refundQuestion',
  },
};

export default function ReviewNoteScreen() {
  const { id, action } = useLocalSearchParams<{ id: string; action: NoteAction }>();
  const queryClient = useQueryClient();
  const theme = useTheme();
  const { data, error: loadError, isPending, refetch } = useAward(id);
  const [rationale, setRationale] = useState('');
  const [sourceCheck, setSourceCheck] = useState('');
  const [sourceConfirmed, setSourceConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // What the writer is looking at. The note is sent for exactly this, never for a silently refreshed revision.
  const [seen, setSeen] = useState<{ version: string; id: string; revision: number; digest: string } | null>(null);

  const copy = Object.hasOwn(COPY, action) ? COPY[action] : null;
  if (!copy) {
    return (
      <Screen header footer={<BackLink />}>
        <Notice tone="danger">Unknown action.</Notice>
      </Screen>
    );
  }
  if (isPending) return <Loading />;
  if (!data) return <LoadFailed error={loadError} retry={refetch} />;

  const latest = data.evidence[0];
  const current = {
    version: data.award.version,
    id: latest?.id ?? '',
    revision: latest?.revision ?? 0,
    digest: latest?.digest ?? '',
  };
  if (!seen) setSeen(current);
  const header = <Stack.Screen options={{ title: data.program.title }} />;

  if (!busy && !allowedActions(data)[copy.allowed]) {
    return (
      <Screen header title={copy.title} footer={<BackLink />}>
        {header}
        <Notice tone="warning">This is not available right now. Check the award for its current state.</Notice>
      </Screen>
    );
  }

  const aboutEvidence = action !== 'REFUND_ESCALATION';
  if (aboutEvidence && seen && (seen.version !== current.version || seen.id !== current.id)) {
    const sameEvidence = seen.id === current.id;
    return (
      <Screen
        header
        footer={
          <>
            <Button
              title={`Review revision ${current.revision}`}
              arrow
              onPress={() => {
                // A new subject needs a new check: never carry the confirmation over.
                setSourceConfirmed(false);
                setSourceCheck('');
                setError(null);
                setSeen(current);
              }}
            />
            <BackLink />
          </>
        }>
        {header}
        <Hero icon="warning" tone="warning" title={sameEvidence ? 'Award changed' : 'Evidence changed'} />
        <Details
          rows={[
            { label: 'Reviewed revision', value: `${seen.revision} · ${shortDigest(seen.digest)}` },
            { label: 'Current revision', value: `${current.revision} · ${shortDigest(current.digest)}` },
          ]}
        />
        <Body>Reassess the current revision before signing.</Body>
      </Screen>
    );
  }

  const approving = action === 'APPROVE';
  const asksCheck = approving || action === 'REQUEST_CHANGES';

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      let caseId: string | undefined;
      if (action === 'REFUND_ESCALATION') {
        const created = await api('/api/v1/cases', caseSchema, {
          method: 'POST',
          body: { award_id: id, kind: action, note: rationale.trim() },
        });
        caseId = created.id;
      } else {
        await api(`/api/v1/awards/${id}/review`, anyOk, {
          method: 'POST',
          body: {
            evidence_id: seen!.id,
            action,
            rationale: rationale.trim(),
            expected_version: seen!.version,
            ...(asksCheck && sourceCheck.trim() ? { source_check_method: sourceCheck.trim() } : {}),
            ...(approving ? { source_confirmed: sourceConfirmed } : {}),
          },
        });
        // The server opens the case with the note; the list is newest first. The note is already saved if this fails.
        if (action === 'DISPUTE') {
          const list = await api('/api/v1/cases', casesSchema).catch(() => null);
          caseId = list?.cases.find((c) => c.award_id === id && c.kind === 'DISPUTE')?.id;
        }
      }
      await queryClient.invalidateQueries({ queryKey: ['award', id] });
      await queryClient.invalidateQueries({ queryKey: ['awards'] });
      // These notes only take effect once the verifier wallet signs the matching transaction.
      if (approving || action === 'REJECT' || action === 'REOPEN') {
        router.replace({ pathname: '/awards/[id]/sign', params: { id, action } });
      } else if (caseId) router.replace(`/cases/${caseId}`);
      else router.back();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not send. Try again.');
      // Refreshing swaps in the "changed" view when the award moved under the writer.
      if (e instanceof ApiError && e.code === 'STALE_VERSION') await refetch();
      setBusy(false);
    }
  };

  return (
    <Screen
      header
      title={copy.title}
      footer={
        <>
          {error ? <Notice tone="danger">{error}</Notice> : null}
          <Button
            title={copy.cta}
            arrow
            onPress={submit}
            loading={busy}
            disabled={
              !rationale.trim() ||
              rationale.length > 2000 ||
              sourceCheck.length > 512 ||
              (approving && (!sourceCheck.trim() || !sourceConfirmed))
            }
          />
          <BackLink title={action === 'REJECT' ? 'Cancel' : 'Back'} />
        </>
      }>
      {header}
      <NoteContext action={action} data={data} />
      {approving ? (
        <Field
          label="How did you check the original source?"
          placeholder="e.g. Compared with the organizer's attendance sheet"
          value={sourceCheck}
          onChangeText={setSourceCheck}
          multiline
          max={512}
        />
      ) : null}
      <Field
        label={copy.field}
        placeholder={copy.placeholder}
        value={rationale}
        onChangeText={setRationale}
        multiline
        max={2000}
      />
      {action === 'REQUEST_CHANGES' ? (
        <Field
          label="What did you check? (optional)"
          placeholder="e.g. Compared with the organizer's attendance sheet"
          value={sourceCheck}
          onChangeText={setSourceCheck}
          max={512}
        />
      ) : null}
      {approving ? (
        <Tap
          accessibilityRole="switch"
          accessibilityState={{ checked: sourceConfirmed }}
          accessibilityLabel="I checked the original source"
          onPress={() => setSourceConfirmed((v) => !v)}
          style={styles.switchRow}>
          <View pointerEvents="none" importantForAccessibility="no-hide-descendants">
            <Switch value={sourceConfirmed} trackColor={{ true: theme.accent }} />
          </View>
          <Body>I checked the original source</Body>
        </Tap>
      ) : null}
      {action === 'DISPUTE' ? <Body>Fundora support staff will see this case.</Body> : null}
      {copy.after.map((line) => (
        <Notice key={line}>{line}</Notice>
      ))}
      {approving ? (
        <Button
          title="Request a correction instead"
          variant="link"
          onPress={() => router.replace({ pathname: '/awards/[id]/review', params: { id, action: 'REQUEST_CHANGES' } })}
        />
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three, minHeight: 48 },
});
