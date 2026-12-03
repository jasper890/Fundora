import { useQuery } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';

import { Banner, Body, Button, Details, Loading, Notice, Screen } from '@/components/ui';
import { api } from '@/lib/api/client';
import { caseSchema } from '@/lib/api/schemas';
import { formatDeadline } from '@/lib/format/date';
import { BackLink } from '@/screens/award/parts';
import { CASE_KIND, CASE_STATUS } from '@/screens/award/records';

export default function CaseStatusScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, error, isPending, isRefetching, refetch } = useQuery({
    queryKey: ['case', id],
    queryFn: () => api(`/api/v1/cases/${encodeURIComponent(id)}`, caseSchema),
  });

  if (isPending) return <Loading />;
  if (!data) {
    return (
      <Screen
        header
        title="Case status"
        footer={
          <>
            <Button title="Try again" onPress={() => refetch()} />
            <BackLink />
          </>
        }>
        <Notice tone="danger">{error?.message ?? 'Case not found.'}</Notice>
      </Screen>
    );
  }

  return (
    <Screen
      header
      title={`${CASE_KIND[data.kind]} status`}
      refreshing={isRefetching}
      onRefresh={refetch}
      footer={
        <>
          <Button title="View award" arrow onPress={() => router.dismissTo(`/awards/${data.award_id}`)} />
          <BackLink />
        </>
      }>
      <Banner tone={data.status === 'RESOLVED' ? 'success' : 'progress'} title={CASE_STATUS[data.status]} />
      {error ? <Notice tone="danger">{error.message}</Notice> : null}
      <Details
        rows={[
          { label: 'Case', value: data.id, mono: true },
          { label: 'Handled by', value: 'Fundora support' },
          { label: 'Award', value: data.award_title },
          { label: 'Opened by', value: data.opened_by },
          { label: 'Opened', value: formatDeadline(data.created_at) },
          { label: 'Last updated', value: formatDeadline(data.updated_at) },
          { label: 'Case note', value: data.note },
          !!data.outcome && { label: 'Outcome', value: data.outcome },
          !!data.outcome_note && { label: 'Outcome note', value: data.outcome_note },
        ]}
      />
      {data.status === 'RESOLVED' ? null : (
        <Body>Check back here for the outcome. Fundora does not send case notifications.</Body>
      )}
      <Notice>Case progress does not change holds or settlement.</Notice>
    </Screen>
  );
}
