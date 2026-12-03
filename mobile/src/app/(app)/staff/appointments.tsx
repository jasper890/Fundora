import { useQueryClient } from '@tanstack/react-query';
import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { Alert } from 'react-native';

import { Banner, Body, Button, Details, Heading, ListRow, Loading, Notice, Screen } from '@/components/ui';
import { useSession } from '@/hooks/use-session';
import { api } from '@/lib/api/client';
import { anyOk, type StaffQueue } from '@/lib/api/schemas';
import { useStaffQueue } from '@/screens/staff/api';

type Appointment = StaffQueue['appointments'][number];

export default function AppointmentsScreen() {
  const { user } = useSession();
  const queryClient = useQueryClient();
  const { data, error, isPending, isRefetching, refetch } = useStaffQueue();
  const [selected, setSelected] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmed, setConfirmed] = useState<Appointment | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  if (isPending) return <Loading />;

  // The queue is oldest first, so that one shows until another is picked.
  const item = data?.appointments.find((a) => a.id === selected) ?? data?.appointments[0];
  const others = data?.appointments.filter((a) => a !== item) ?? [];
  const own = !!item && item.username === user?.username;

  const confirm = async (target: Appointment) => {
    setBusy(true);
    setConfirmed(null);
    setFailure(null);
    try {
      await api(`/api/v1/staff/invites/${target.id}/confirm`, anyOk, { method: 'POST', body: {} });
      setConfirmed(target);
    } catch (e) {
      setFailure(e instanceof Error ? e.message : 'Could not confirm. Try again.');
    } finally {
      await queryClient.invalidateQueries({ queryKey: ['staff-queue'] });
      setBusy(false);
    }
  };

  const ask = (target: Appointment) =>
    Alert.alert(
      'Record this appointment?',
      `Account: ${target.username}\nWallet: ${target.public_wallet}\nProject: ${target.program_title}`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Record appointment', onPress: () => void confirm(target) },
      ],
    );

  return (
    <Screen
      header
      title="Confirm verifier appointment"
      refreshing={isRefetching}
      onRefresh={refetch}
      footer={
        <>
          {item ? (
            <Button title="Record appointment" arrow onPress={() => ask(item)} loading={busy} disabled={own} />
          ) : null}
          <Button title="Back" variant="link" onPress={() => router.back()} />
        </>
      }>
      <Stack.Screen options={{ title: 'Fundora support' }} />
      {confirmed ? (
        <Banner tone="success" title="Appointment recorded">
          {`${confirmed.username} is now a verifier on ${confirmed.program_title}.`}
        </Banner>
      ) : (
        <Banner title="Staff review" />
      )}
      {failure ? <Notice tone="danger">{failure}</Notice> : null}
      {error ? <Notice tone="danger">{error.message}</Notice> : null}
      {data && !item ? <Notice>No appointments are waiting.</Notice> : null}
      {item ? (
        <Details
          key={item.id}
          rows={[
            { label: 'Verifier', value: item.username },
            { label: 'Wallet', value: item.public_wallet, mono: true },
            { label: 'Project', value: item.program_title },
            { label: 'Sponsor', value: item.sponsor_name },
            { label: 'Invitation label', value: item.label },
            { label: 'Appointment', value: 'Pending staff verification' },
          ]}
        />
      ) : null}
      {own ? <Notice tone="warning">This is your own appointment. Another staff member has to confirm it.</Notice> : null}
      {item ? (
        <Body>Verify independence for this project. Wallet control and fee readiness are checked separately.</Body>
      ) : null}
      {others.length ? <Heading>Also waiting</Heading> : null}
      {others.map((a) => (
        <ListRow
          key={a.id}
          icon="person"
          title={a.username}
          subtitle={a.program_title}
          onPress={
            busy
              ? undefined
              : () => {
                  setSelected(a.id);
                  setConfirmed(null);
                  setFailure(null);
                }
          }
        />
      ))}
    </Screen>
  );
}
