import { useQueryClient } from '@tanstack/react-query';
import * as Clipboard from 'expo-clipboard';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert } from 'react-native';

import {
  Banner,
  Body,
  Button,
  Card,
  Details,
  Field,
  Heading,
  ListRow,
  Loading,
  Notice,
  ProjectSummary,
  Row,
  Screen,
} from '@/components/ui';
import { useAwards } from '@/hooks/use-awards';
import { useSession } from '@/hooks/use-session';
import { api } from '@/lib/api/client';
import { inviteCreatedSchema, type Invite } from '@/lib/api/schemas';
import { formatTestnetXlm } from '@/lib/format/amount';
import { formatDeadline } from '@/lib/format/date';
import { INVITE_STATUS, ROLE_NAME } from '@/screens/projects/labels';
import { back, Unavailable } from '@/screens/projects/parts';
import { useInvites, usePrograms } from '@/screens/projects/queries';

type Role = 'RECIPIENT' | 'VERIFIER';

export default function InvitesScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const queryClient = useQueryClient();
  const { user } = useSession();
  const programs = usePrograms();
  const awards = useAwards();
  const program = programs.data?.programs.find((p) => p.id === id);
  const sponsor = program?.my_role === 'SPONSOR';
  const invites = useInvites(id, sponsor);
  const [adding, setAdding] = useState(false);
  const [role, setRole] = useState<Role>('RECIPIENT');
  const [label, setLabel] = useState('');
  // The code is shown once: kept in this screen's memory only, never in the query cache or storage.
  const [issued, setIssued] = useState<{ code: string; expires_at: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);

  if (programs.isPending || (sponsor && invites.isPending)) return <Loading />;
  if (programs.data && !sponsor) return <Unavailable />;
  if (!program || !invites.data) {
    return (
      <Screen
        header
        title="Invite participants"
        footer={<Button title="Try again" onPress={() => (programs.refetch(), invites.refetch())} />}>
        <Notice tone="danger">{(programs.error ?? invites.error)?.message ?? 'Could not load invitations.'}</Notice>
      </Screen>
    );
  }

  const list = invites.data.invites;
  const form = !issued && (adding || list.length === 0);
  const expired = list.find((i) => i.status === 'expired');

  const issue = async (path: string, body: unknown) => {
    setMessage(null);
    setBusy(true);
    try {
      const created = await api(path, inviteCreatedSchema, { method: 'POST', body });
      setIssued(created);
      setAdding(false);
      setLabel('');
      await queryClient.invalidateQueries({ queryKey: ['invites', id] });
    } catch (e) {
      setMessage({ tone: 'danger', text: e instanceof Error ? e.message : 'Something went wrong.' });
    } finally {
      setBusy(false);
    }
  };

  const reissue = (invite: Invite) =>
    Alert.alert(
      'Reissue this invitation?',
      'The old code stops working, and anyone who accepted it but is not active yet is unlinked.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Reissue', onPress: () => issue(`/api/v1/invites/${invite.id}/reissue`, {}) },
      ],
    );

  return (
    <Screen
      header
      title={issued || form ? 'Invite participants' : 'Participant invitation status'}
      refreshing={invites.isRefetching}
      onRefresh={() => (invites.refetch(), programs.refetch())}
      footer={
        <>
          {issued ? (
            <Button title="Done" arrow onPress={() => setIssued(null)} />
          ) : form ? (
            <Button
              title="Create invite code"
              arrow
              loading={busy}
              disabled={!label.trim()}
              onPress={() => issue(`/api/v1/programs/${id}/invites`, { role, label: label.trim() })}
            />
          ) : expired ? (
            <Button
              title={`Reissue ${ROLE_NAME[expired.role].toLowerCase()} invitation`}
              arrow
              loading={busy}
              onPress={() => reissue(expired)}
            />
          ) : (
            <Button title="Invite another participant" arrow onPress={() => setAdding(true)} />
          )}
          <Button title="Back" variant="link" onPress={form && list.length > 0 ? () => setAdding(false) : back} />
        </>
      }>
      <Stack.Screen options={{ title: program.title }} />
      <Banner title="Draft" />
      <ProjectSummary title={program.title} subtitle={user?.username} />
      {message ? <Notice tone={message.tone}>{message.text}</Notice> : null}

      {issued ? (
        <Card>
          <Row label="Invite code" value={issued.code} mono />
          <Body muted>
            Shown only once. Give it to this person yourself; Fundora sends nothing. Expires{' '}
            {formatDeadline(issued.expires_at)}.
          </Body>
          <Button
            title="Copy code"
            variant="secondary"
            onPress={async () => {
              await Clipboard.setStringAsync(issued.code);
              setMessage({ tone: 'success', text: 'Code copied.' });
            }}
          />
        </Card>
      ) : null}

      {form ? <Heading>Role</Heading> : null}
      {form
        ? (['RECIPIENT', 'VERIFIER'] as const).map((r) => (
            <ListRow
              key={r}
              icon="person"
              title={r === 'VERIFIER' ? 'Independent verifier' : 'Recipient'}
              value={role === r ? 'Selected' : undefined}
              onPress={() => setRole(r)}
            />
          ))
        : null}
      {form ? <Field label="Name for this invitation" value={label} onChangeText={setLabel} maxLength={80} /> : null}

      {!form && !issued
        ? list.map((invite) => (
            <Card key={invite.id}>
              <Row label={`${ROLE_NAME[invite.role]} · ${invite.label}`} value={INVITE_STATUS[invite.status]} />
              {invite.status === 'pending' ? <Body muted>Expires {formatDeadline(invite.expires_at)}</Body> : null}
              {invite.status !== 'active' && invite.id !== expired?.id ? (
                <Button title="Reissue invitation" variant="secondary" disabled={busy} onPress={() => reissue(invite)} />
              ) : null}
            </Card>
          ))
        : null}
      {!form && !issued && awards.data ? (
        <Details rows={[{ label: 'Planned award', value: formatTestnetXlm(awards.data.amount_base_units) }]} />
      ) : null}
      {!form && !issued && expired ? (
        <Button title="Invite another participant" variant="secondary" onPress={() => setAdding(true)} />
      ) : null}

      <Body>
        Separate invitations enroll each role. Staff checks the verifier’s appointment after acceptance. Deployment
        follows accepted memberships and wallet readiness.
      </Body>
    </Screen>
  );
}
