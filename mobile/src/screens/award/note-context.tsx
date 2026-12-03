import { Banner, Body, Card, Details, Heading, Notice } from '@/components/ui';
import type { AwardDetail } from '@/lib/api/schemas';
import { formatDeadline } from '@/lib/format/date';
import { shortDigest } from '@/screens/award/actions';
import { EvidenceCard, Group } from '@/screens/award/parts';

export type NoteAction = 'APPROVE' | 'REQUEST_CHANGES' | 'DISPUTE' | 'REJECT' | 'REOPEN' | 'REFUND_ESCALATION';

/** What the writer sees above the note field (17, 22A, 23, 26, 24). */
export function NoteContext({ action, data }: { action: NoteAction; data: AwardDetail }) {
  const { award, program, evidence } = data;
  const latest = evidence[0];
  const verifier = award.parties?.verifier.username ?? 'Verifier';
  const revision = latest ? `${latest.revision} · ${shortDigest(latest.digest)}` : '';
  const hold = (active: boolean) => (active ? 'Active' : 'Clear');
  const dates = [
    { label: 'Claim cutoff', value: formatDeadline(program.claim_deadline) },
    { label: 'Review cutoff', value: formatDeadline(program.review_deadline) },
    { label: 'Payout cutoff', value: formatDeadline(program.payout_deadline) },
  ];

  switch (action) {
    case 'APPROVE':
      return (
        <Group>
          <Body muted>Open the files and check the original source before you confirm.</Body>
          {latest ? <EvidenceCard version={latest} /> : null}
          <Details
            inline
            rows={[
              { label: 'Your role', value: `Verifier · ${verifier}` },
              { label: 'Current award version', value: award.version },
              { label: 'Sponsor hold', value: hold(award.sponsor_hold) },
              { label: 'Verifier hold', value: hold(award.verifier_hold) },
            ]}
          />
        </Group>
      );
    case 'REQUEST_CHANGES':
      return (
        <Group>
          <Banner title="Correction note" />
          <Details rows={[{ label: 'Current revision', value: revision }]} />
          {latest ? <EvidenceCard version={latest} /> : null}
        </Group>
      );
    case 'REJECT':
      return (
        <Group>
          <Banner tone="warning" title="Rejection preview" />
          <Details
            rows={[
              { label: 'Revision', value: revision },
              { label: `Signer · ${verifier}`, value: award.verifier_member.public_wallet, mono: true },
              { label: 'Network', value: 'Stellar Testnet' },
              { label: 'Network fee', value: 'The maximum fee is shown before you sign' },
              { label: 'Review cutoff', value: formatDeadline(program.review_deadline) },
            ]}
          />
        </Group>
      );
    case 'REOPEN':
      return (
        <Group>
          <Banner
            tone={award.status === 'REJECTED' ? 'danger' : 'success'}
            title={award.status === 'REJECTED' ? 'Award rejected' : 'Award approved'}
          />
          <Heading flush>Current verifier</Heading>
          <Details rows={[{ label: verifier, value: award.verifier_member.public_wallet, mono: true }]} />
          <Heading flush>Key dates</Heading>
          <Details inline rows={dates} />
          <Notice>Reopening is only available before the review cutoff.</Notice>
          <Card>
            <Heading flush>After confirmation</Heading>
            <Body>The award returns to Submitted for review and any prior approval clears.</Body>
          </Card>
        </Group>
      );
    case 'DISPUTE':
      return <Banner title="Dispute case" />;
    case 'REFUND_ESCALATION':
      return (
        <Group>
          <Banner title="Refund question" />
          <Details
            rows={[
              { label: 'Payout cutoff', value: formatDeadline(program.payout_deadline) },
              { label: 'Award contract', value: award.contract_id ?? 'Not reported', mono: true },
            ]}
          />
        </Group>
      );
  }
}
