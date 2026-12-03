import {
  AmountCard,
  Banner,
  Body,
  Card,
  Checklist,
  Details,
  Heading,
  Hero,
  Notice,
  PageTitle,
  Pill,
  ProjectSummary,
} from '@/components/ui';
import type { AwardDetail } from '@/lib/api/schemas';
import { formatTestnetXlm } from '@/lib/format/amount';
import { formatDeadline, timeLeft } from '@/lib/format/date';
import { awardStatus } from '@/lib/format/status';
import { shortDigest, type allowedActions } from '@/screens/award/actions';
import { Group } from '@/screens/award/parts';

function names({ award }: AwardDetail) {
  return {
    sponsor: award.parties?.sponsor.username ?? 'Sponsor',
    verifier: award.parties?.verifier.username ?? 'Verifier',
    recipient: award.parties?.recipient.username ?? award.recipient_username,
  };
}

const ESCROWED = ['FUNDED', 'SUBMITTED', 'APPROVED', 'REJECTED'];
const AMOUNT_LABEL: Record<string, string> = {
  PAID: 'Paid to recipient',
  REFUNDED: 'Refunded to sponsor',
  CANCELLED: 'Cancelled award',
};

/** The top of the award screen: title, state, and the block the current situation calls for (13, 16A, 19, 22, 28). */
export function Overview({
  data,
  can,
  text,
  waiting,
}: {
  data: AwardDetail;
  can: ReturnType<typeof allowedActions>;
  text: string;
  waiting: boolean;
}) {
  const { award, program, evidence, notes } = data;
  const { status } = award;
  const who = names(data);
  const amount = formatTestnetXlm(data.amount_base_units);
  const draft = !award.last_confirmed_ledger && status === 'CREATED';
  const label = draft ? 'Draft · not deployed' : awardStatus(status).label;
  const latest = evidence[0];
  const changes = can.addEvidence && !!award.changes_requested;
  const request = notes.find((n) => n.kind === 'REQUEST_CHANGES');
  const holdNames = [award.sponsor_hold && 'sponsor', award.verifier_hold && 'verifier'].filter(Boolean).join(' and ');

  const unresolved = award.unresolved_operation ? (
    <Banner tone="warning" title="Transaction not confirmed yet" />
  ) : null;
  const holdBanner = holdNames ? (
    <Banner tone="warning" title={`On hold by the ${holdNames}`}>
      A hold blocks approval and payment.
    </Banner>
  ) : null;

  if (can.pay) {
    return (
      <Group>
        <PageTitle title="Release payment" subtitle="Review payout" />
        <ProjectSummary
          title={program.title}
          subtitle={who.sponsor}
          detail={latest ? `Revision ${latest.revision} · ${shortDigest(latest.digest)}` : undefined}
          chip={<Pill label="Current approval" tone="success" />}
        />
        <Heading flush>Both holds clear</Heading>
        <Checklist
          items={[
            { label: 'Sponsor hold', detail: 'Clear', state: 'done' },
            { label: 'Verifier hold', detail: 'Clear', state: 'done' },
          ]}
        />
        <Heading flush>Payout details</Heading>
        <Details
          rows={[
            { label: 'Amount', value: amount },
            { label: 'From · award escrow contract', value: award.contract_id ?? 'Not reported', mono: true },
            { label: `To · ${who.recipient}`, value: award.recipient_member.public_wallet, mono: true },
            { label: 'Network', value: 'Stellar Testnet' },
            { label: `Payout cutoff · ${timeLeft(program.payout_deadline)}`, value: formatDeadline(program.payout_deadline) },
          ]}
        />
      </Group>
    );
  }

  if (can.refund) {
    return (
      <Group>
        <PageTitle title="Payout cutoff reached" />
        {holdBanner}
        <ProjectSummary title={program.title} subtitle={who.sponsor} chip={<Pill label={label} tone="progress" />} />
        <Details
          inline
          rows={[
            { label: 'Award amount', value: amount },
            { label: 'Payout cutoff', value: formatDeadline(program.payout_deadline) },
          ]}
        />
        <Notice tone="warning">The payout cutoff has passed. The unpaid award can be refunded, even if it is on hold.</Notice>
        <Card>
          <Heading flush>Next step</Heading>
          <Body>Check the refund, then sign it with the sponsor wallet.</Body>
        </Card>
      </Group>
    );
  }

  if (changes && request) {
    return (
      <Group>
        <PageTitle title="Changes requested" />
        {holdBanner}
        <Banner title="Correction note" />
        <Details
          rows={[
            { label: 'Reviewed revision', value: String(request.evidence_revision) },
            { label: 'Claim cutoff', value: formatDeadline(program.claim_deadline) },
          ]}
        />
        <Body>
          &ldquo;{request.note}&rdquo; — {request.author_username}
        </Body>
        <Notice>This request leaves award state and deadlines unchanged. New evidence gets a new revision.</Notice>
      </Group>
    );
  }

  return (
    <Group>
      {waiting ? (
        <Hero icon="pending" title="Waiting for submission">
          Evidence will appear after the recipient submission is confirmed.
        </Hero>
      ) : (
        <PageTitle title={program.title} />
      )}
      {unresolved}
      <Banner tone={awardStatus(status).tone} title={label} />
      {holdBanner}
      <ProjectSummary title={program.title} subtitle={who.sponsor} />
      <AmountCard
        label={AMOUNT_LABEL[status] ?? (!draft && ESCROWED.includes(status) ? 'Award in escrow' : 'Planned award')}
        amount={amount}
        caption="Stellar Testnet"
      />
      <Details
        rows={[
          { label: `Recipient · ${who.recipient}`, value: award.recipient_member.public_wallet, mono: true },
          { label: `Claim cutoff · ${timeLeft(program.claim_deadline)}`, value: formatDeadline(program.claim_deadline) },
        ]}
      />
      <Body>{text}</Body>
    </Group>
  );
}

/** Parties, deadlines, holds and the requirement: the same in every state. */
export function Terms({ data }: { data: AwardDetail }) {
  const { award, program } = data;
  const who = names(data);
  const holds = !!award.last_confirmed_ledger && ESCROWED.includes(award.status);
  const hold = (label: string, active: boolean) => ({
    label,
    value: active ? 'Active' : 'Clear',
    chip: active ? ('warning' as const) : ('success' as const),
  });
  const deadline = (label: string, iso: string) => ({ label: `${label} · ${timeLeft(iso)}`, value: formatDeadline(iso) });
  return (
    <Group>
      <Heading>Parties</Heading>
      <Details
        rows={[
          { label: `Sponsor · ${who.sponsor}`, value: award.sponsor_member.public_wallet, mono: true },
          { label: `Verifier · ${who.verifier}`, value: award.verifier_member.public_wallet, mono: true },
          { label: `Payment goes to · ${who.recipient}`, value: award.recipient_member.public_wallet, mono: true },
          !!award.contract_id && { label: 'Award contract', value: award.contract_id, mono: true },
        ]}
      />
      <Heading>Deadlines</Heading>
      <Details
        rows={[
          deadline('Claim cutoff', program.claim_deadline),
          deadline('Review cutoff', program.review_deadline),
          deadline('Payout cutoff', program.payout_deadline),
        ]}
      />
      <Body muted>After the payout cutoff, the sponsor can reclaim an unpaid award, even when it is on hold.</Body>
      {holds ? (
        <Group>
          <Heading>Holds</Heading>
          <Details inline rows={[hold('Sponsor hold', award.sponsor_hold), hold('Verifier hold', award.verifier_hold)]} />
        </Group>
      ) : null}
      <Heading>Requirement</Heading>
      <Body>{program.requirements_text}</Body>
    </Group>
  );
}
