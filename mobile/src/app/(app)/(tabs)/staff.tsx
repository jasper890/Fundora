import { router } from 'expo-router';

import { Banner, Body, BrandBar, Button, Heading, ListRow, Loading, Notice, Screen } from '@/components/ui';
import { useSession } from '@/hooks/use-session';
import { useStaffQueue } from '@/screens/staff/api';
import { CASE_KIND, CASE_STATUS } from '@/screens/staff/case';
import { ResetCode } from '@/screens/staff/reset-code';

export default function StaffScreen() {
  const { user } = useSession();
  const { data, error, isPending, isRefetching, refetch } = useStaffQueue();
  if (isPending) return <Loading />;

  const waiting = data?.appointments.length ?? 0;
  // The queue is newest first: the last case has waited longest.
  const next = data?.cases.at(-1);
  const open = (id: string) => router.push({ pathname: '/staff/cases/[id]', params: { id } });

  return (
    <Screen
      top={<BrandBar name={user?.username} onAvatar={() => router.push('/account')} />}
      title="Staff support"
      refreshing={isRefetching}
      onRefresh={refetch}
      footer={next ? <Button title="Open next case" arrow onPress={() => open(next.id)} /> : undefined}>
      <Banner title="Staff · open cases" />
      {error ? <Notice tone="danger">{error.message}</Notice> : null}
      {data && data.cases.length === 0 ? <Notice>No open cases.</Notice> : null}
      {data?.cases.map((c) => (
        <ListRow
          key={c.id}
          icon="note"
          title={c.award_title}
          subtitle={`${CASE_KIND[c.kind]} · opened by ${c.opened_by}`}
          value={CASE_STATUS[c.status].label}
          onPress={() => open(c.id)}
        />
      ))}
      {next ? <Body>Open a case to record its outcome.</Body> : null}

      <Heading>Verifier appointments</Heading>
      {data ? (
        <ListRow
          icon="person"
          title={waiting ? `${waiting} waiting for confirmation` : 'None waiting'}
          subtitle="Check independence, then confirm"
          onPress={() => router.push('/staff/appointments')}
        />
      ) : null}

      <Heading>Account help</Heading>
      <ListRow
        icon="add"
        title="Enable a sponsor"
        subtitle="Let an account create its first project"
        onPress={() => router.push('/staff/sponsors')}
      />
      <ResetCode />
    </Screen>
  );
}
