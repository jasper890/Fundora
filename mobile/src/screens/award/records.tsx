import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';

import { Body, Card, Heading, ListRow, Notice } from '@/components/ui';
import { api } from '@/lib/api/client';
import { activitySchema, casesSchema, type AwardDetail, type SupportCase } from '@/lib/api/schemas';
import { formatDeadline } from '@/lib/format/date';
import { Group } from '@/screens/award/parts';

// Keys sit under ['award', id] so every refresh of the award also refreshes these.
export function useAwardCases(awardId: string) {
  return useQuery({
    queryKey: ['award', awardId, 'cases'],
    queryFn: () => api('/api/v1/cases', casesSchema),
    select: (data) => data.cases.filter((c) => c.award_id === awardId),
  });
}

export function useAwardActivity(awardId: string) {
  return useQuery({
    queryKey: ['award', awardId, 'activity'],
    queryFn: () => api(`/api/v1/activity?award_id=${awardId}`, activitySchema),
    select: (data) => data.items.filter((item) => item.kind === 'chain'),
  });
}

export const CASE_KIND: Record<SupportCase['kind'], string> = {
  DISPUTE: 'Dispute',
  REFUND_ESCALATION: 'Refund question',
  SUPPORT: 'Support request',
};

export const CASE_STATUS: Record<SupportCase['status'], string> = {
  OPEN: 'Open',
  IN_REVIEW: 'In review',
  RESOLVED: 'Resolved',
};

const ACTION: Record<string, string> = {
  DEPLOY: 'Deployment',
  FUND: 'Escrow funding',
  CANCEL: 'Cancellation',
  SUBMIT: 'Evidence submission',
  APPROVE: 'Approval',
  REJECT: 'Rejection',
  REOPEN: 'Review reopening',
  SET_HOLD: 'Hold change',
  REPLACE_VERIFIER: 'Verifier replacement',
  PAY: 'Payout',
  REFUND: 'Refund',
  EXTEND_TTL: 'Lifetime extension',
};

const STATUS: Record<string, string> = {
  CONFIRMED_SUCCESS: 'Confirmed',
  CONFIRMED_FAILED: 'Failed',
  UNKNOWN: 'Outcome unknown',
};

export function Notes({ notes }: { notes: AwardDetail['notes'] }) {
  if (notes.length === 0) return null;
  return (
    <Group>
      <Heading>Change requests and disputes</Heading>
      {notes.map((note) => (
        <Card key={note.id}>
          <Body>
            {note.kind === 'REQUEST_CHANGES' ? 'Changes requested' : 'Dispute'} · {note.author_username}
          </Body>
          <Body muted>
            About revision {note.evidence_revision} · {formatDeadline(note.created_at)}
          </Body>
          <Body>{note.note}</Body>
          {note.source_check ? <Body muted>Checked: {note.source_check}</Body> : null}
        </Card>
      ))}
      <Body muted>This award&apos;s sponsor, verifier and recipient can see these notes.</Body>
    </Group>
  );
}

export function Cases({ awardId }: { awardId: string }) {
  const { data, error } = useAwardCases(awardId);
  if (error) return <Notice tone="warning">Could not load support cases. Pull down to try again.</Notice>;
  if (!data?.length) return null;
  return (
    <Group>
      <Heading>Support cases</Heading>
      {data.map((item) => (
        <ListRow
          key={item.id}
          icon="support"
          title={`${CASE_KIND[item.kind]} · ${CASE_STATUS[item.status]}`}
          subtitle={formatDeadline(item.created_at)}
          onPress={() => router.push(`/cases/${item.id}`)}
        />
      ))}
    </Group>
  );
}

export function Transactions({ awardId, roles }: { awardId: string; roles: AwardDetail['award']['my_roles'] }) {
  const { data, error } = useAwardActivity(awardId);
  if (error) return <Notice tone="warning">Could not load transactions. Pull down to try again.</Notice>;
  if (!data?.length) return null;
  // The status route answers the actor, sponsor and verifier; a recipient's own action is SUBMIT.
  const all = roles.includes('SPONSOR') || roles.includes('VERIFIER');
  return (
    <Group>
      <Heading>Transactions</Heading>
      {data.map((item) => {
        const openable = all || item.action === 'SUBMIT';
        return (
          <ListRow
            key={item.id}
            icon="note"
            title={`${ACTION[item.action] ?? item.action} · ${STATUS[item.status] ?? 'Waiting for confirmation'}`}
            subtitle={[formatDeadline(item.at), !openable && item.tx_hash].filter(Boolean).join(' · ')}
            onPress={openable ? () => router.push(`/receipts/${item.id}`) : undefined}
          />
        );
      })}
    </Group>
  );
}
