import { useQuery, useQueryClient } from '@tanstack/react-query';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, StyleSheet, Switch, View } from 'react-native';

import { Banner, Body, Button, Card, Details, Field, Heading, Loading, Notice, Screen } from '@/components/ui';
import { Spacing, useTheme } from '@/constants/theme';
import { api } from '@/lib/api/client';
import { caseSchema, type SupportCase } from '@/lib/api/schemas';
import { formatDeadline } from '@/lib/format/date';
import { CASE_KIND, CASE_STATUS, outcomeBody } from '@/screens/staff/case';

export default function StaffCaseScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, error, isPending, isRefetching, refetch } = useQuery({
    queryKey: ['case', id],
    queryFn: () => api(`/api/v1/cases/${id}`, caseSchema),
  });
  if (isPending) return <Loading />;
  if (!data) {
    return (
      <Screen header>
        <Notice tone="danger">{error?.message ?? 'Case not found.'}</Notice>
        <Button title="Try again" variant="secondary" onPress={() => void refetch()} />
      </Screen>
    );
  }
  return <CaseOutcome item={data} refreshing={isRefetching} onRefresh={refetch} />;
}

// Mounted once the case has loaded, so the fields start from what is already recorded.
function CaseOutcome({ item, refreshing, onRefresh }: { item: SupportCase; refreshing: boolean; onRefresh: () => void }) {
  const theme = useTheme();
  const queryClient = useQueryClient();
  const [outcome, setOutcome] = useState(item.outcome ?? '');
  const [note, setNote] = useState(item.outcome_note ?? '');
  const [resolve, setResolve] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const resolved = item.status === 'RESOLVED';
  const body = outcomeBody(resolve, outcome, note);

  const edit = (set: (text: string) => void) => (text: string) => {
    setSaved(false);
    set(text);
  };

  const record = async () => {
    setBusy(true);
    setSaved(false);
    setError(null);
    try {
      const updated = await api(`/api/v1/cases/${item.id}/outcome`, caseSchema, { method: 'POST', body });
      queryClient.setQueryData(['case', item.id], updated);
      setSaved(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not record the outcome. Try again.');
      await queryClient.invalidateQueries({ queryKey: ['case', item.id] });
    } finally {
      await queryClient.invalidateQueries({ queryKey: ['staff-queue'] });
      await queryClient.invalidateQueries({ queryKey: ['cases'] });
      setBusy(false);
    }
  };

  const submit = () => {
    if (!resolve) return void record();
    Alert.alert('Resolve this case?', `${item.award_title}\n\nA resolved case cannot be changed.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Resolve case', onPress: () => void record() },
    ]);
  };

  return (
    <Screen
      header
      title="Record case outcome"
      subtitle={resolved ? 'This case is closed.' : 'Record where this case stands. The person who opened it can read what you write.'}
      refreshing={refreshing}
      onRefresh={onRefresh}
      footer={
        resolved ? (
          <Button title="Back" variant="link" onPress={() => router.back()} />
        ) : (
          <Button title="Record case outcome" onPress={submit} loading={busy} disabled={!body} />
        )
      }>
      <Stack.Screen options={{ title: item.award_title }} />
      <Banner tone={CASE_STATUS[item.status].tone} title={CASE_STATUS[item.status].label} />
      {saved ? <Notice tone="success">Outcome recorded.</Notice> : null}
      {error ? <Notice tone="danger">{error}</Notice> : null}
      <Details
        inline
        rows={[
          { label: 'Type', value: CASE_KIND[item.kind] },
          { label: 'Opened by', value: item.opened_by },
          { label: 'Opened', value: formatDeadline(item.created_at) },
          { label: 'Updated', value: formatDeadline(item.updated_at) },
        ]}
      />
      <Details rows={[{ label: 'Case ID', value: item.id, mono: true }]} />
      <Heading>What was reported</Heading>
      <Card>
        <Body>{item.note}</Body>
      </Card>
      {resolved ? (
        <>
          <Details
            rows={[
              { label: 'Outcome', value: item.outcome ?? 'None recorded' },
              !!item.outcome_note && { label: 'Case note', value: item.outcome_note },
            ]}
          />
          <Notice>A resolved case cannot be changed.</Notice>
        </>
      ) : (
        <>
          <Field
            label={resolve ? 'Case outcome' : 'Case outcome (optional until resolved)'}
            value={outcome}
            onChangeText={edit(setOutcome)}
            max={500}
          />
          <Field label="Case note (optional)" value={note} onChangeText={edit(setNote)} multiline max={2000} />
          <View style={styles.switchRow}>
            <Switch
              value={resolve}
              onValueChange={setResolve}
              trackColor={{ true: theme.accent }}
              accessibilityLabel="Resolve this case. This is final."
            />
            <Body>Resolve this case (final)</Body>
          </View>
          <Notice>
            {resolve ? 'The case will be marked resolved.' : 'The case will be marked in review.'} This moves no funds and does
            not change the award.
          </Notice>
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three, minHeight: 48 },
});
