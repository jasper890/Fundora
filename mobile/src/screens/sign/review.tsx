// The review before a signature (11 12 15 18 43 23 26 27 29 42 50 25A and the hold variants). Every value the
// phone signer checks comes from the server preview; nothing here is estimated.
import type { ReactNode } from 'react';

import { AmountCard, Banner, Body, Checklist, Details, Heading, Notice, ProjectSummary, Screen, type Detail } from '@/components/ui';
import type { AwardDetail, ChainPreview } from '@/lib/api/schemas';
import { formatTestnetXlm } from '@/lib/format/amount';
import { formatDeadline } from '@/lib/format/date';
import type { ChainAction } from '@/lib/format/next-step';
import { awardStatus } from '@/lib/format/status';

import { actionCopy, type Holder } from './copy';

/** The account name for a wallet this award knows; the address is always shown in full as well. */
export function walletName(data: AwardDetail, wallet: string): string | null {
  const known = [
    ...Object.values(data.award.parties ?? {}),
    ...data.award.replacement_candidates,
  ].find((p) => p.public_wallet === wallet);
  return known?.username ?? null;
}

export function holdContext(data: AwardDetail, preview: ChainPreview | null | undefined) {
  const holder: Holder = preview?.signer === data.award.verifier_member.public_wallet ? 'verifier' : 'sponsor';
  return {
    holder,
    held: !!preview?.held,
    otherActive: holder === 'sponsor' ? data.award.verifier_hold : data.award.sponsor_hold,
  };
}

/** Ledger seconds as a date; anything unreadable is shown as sent. */
function fromSeconds(seconds: string) {
  const date = new Date(Number(seconds) * 1000);
  return Number.isNaN(date.getTime()) ? seconds : formatDeadline(date.toISOString());
}

const onOff = (held: boolean) => (held ? 'Active' : 'Clear');

export function SignReview({
  action,
  preview,
  data,
  expires,
  appWasmHash,
  children,
  footer,
}: {
  action: ChainAction;
  preview: ChainPreview;
  data: AwardDetail;
  expires: number | null;
  appWasmHash: string;
  children?: ReactNode;
  footer: ReactNode;
}) {
  const { award, program } = data;
  const hold = holdContext(data, preview);
  const copy = actionCopy(action, hold);
  const amount = formatTestnetXlm(preview.amount_base_units);
  const named = (label: string, wallet: string): Detail => {
    const name = walletName(data, wallet);
    return { label: name ? `${label} · ${name}` : label, value: wallet, mono: true };
  };

  const destination =
    action === 'FUND'
      ? { label: 'Destination · award escrow contract', value: preview.contract_id ?? 'Missing', mono: true }
      : action === 'PAY'
        ? named('Destination · recipient', preview.recipient ?? 'Missing')
        : action === 'REFUND'
          ? named('Destination · original sponsor', preview.signer)
          : null;

  const showsEvidence = ['SUBMIT', 'APPROVE', 'REJECT', 'REOPEN'].includes(action);
  const cutoff = (label: string, iso: string): Detail => ({ label, value: formatDeadline(iso) });
  const cutoffs: Detail[] =
    action === 'SUBMIT' || action === 'REOPEN' || action === 'REPLACE_VERIFIER'
      ? [
          cutoff('Claim cutoff', program.claim_deadline),
          cutoff('Review cutoff', program.review_deadline),
          cutoff('Payout cutoff', program.payout_deadline),
        ]
      : action === 'APPROVE' || action === 'REJECT'
        ? [cutoff('Review cutoff', program.review_deadline)]
        : action === 'FUND'
          ? [cutoff('Claim cutoff', program.claim_deadline)]
          : action === 'PAY' || action === 'REFUND'
            ? [cutoff('Payout cutoff', program.payout_deadline)]
            : [];

  const deploy = action === 'DEPLOY' ? preview.deploy : null;

  return (
    <Screen header title={copy.title} footer={footer}>
      {action === 'REOPEN' && award.status === 'REJECTED' ? (
        <Banner tone="danger" title="Award rejected" />
      ) : (
        <Banner title={copy.banner} />
      )}
      <ProjectSummary
        title={program.title}
        subtitle={`Recipient: ${award.recipient_username}`}
        detail={awardStatus(award.status).label}
      />
      {action === 'FUND' || action === 'PAY' || action === 'REFUND' ? (
        <AmountCard
          label={action === 'FUND' ? 'Escrow funding' : action === 'PAY' ? 'Payout from escrow' : 'Amount to refund'}
          amount={amount}
          caption="Stellar Testnet · no real value"
        />
      ) : null}
      <Notice>{copy.changes}</Notice>

      <Details
        rows={[
          named('Signer (this wallet)', preview.signer),
          destination,
          { label: 'Network', value: 'Stellar Testnet' },
          destination
            ? { label: 'Amount moved', value: amount }
            : { label: 'Funds moved by this step', value: `None. The award amount is ${amount}` },
          { label: 'Maximum network fee', value: formatTestnetXlm(preview.maximum_fee_base_units) },
          {
            label: 'This preview expires',
            value: expires
              ? formatDeadline(new Date(expires * 1000).toISOString())
              : preview.mode === 'fakerpc'
                ? 'No expiry on the local test server'
                : 'Unknown',
          },
          preview.contract_id && action !== 'FUND'
            ? { label: 'Award contract', value: preview.contract_id, mono: true }
            : null,
          preview.expected_version != null ? { label: 'Award version', value: preview.expected_version } : null,
        ]}
      />

      {showsEvidence ? (
        <Details
          rows={[
            preview.evidence_revision ? { label: 'Evidence revision', value: String(preview.evidence_revision) } : null,
            preview.evidence_digest ? { label: 'Evidence digest', value: preview.evidence_digest, mono: true } : null,
          ]}
        />
      ) : null}

      {action === 'APPROVE' ? (
        // The server refuses to prepare an approval without the verifier's source confirmation.
        <Checklist
          items={[
            { label: 'You confirmed you checked the original source', state: 'done' },
            { label: `Sponsor hold: ${onOff(award.sponsor_hold)}`, state: award.sponsor_hold ? 'failed' : 'done' },
            { label: `Verifier hold: ${onOff(award.verifier_hold)}`, state: award.verifier_hold ? 'failed' : 'done' },
          ]}
        />
      ) : null}

      {action === 'SET_HOLD' ? (
        <Details
          rows={(['sponsor', 'verifier'] as const).map((who) => {
            const now = who === 'sponsor' ? award.sponsor_hold : award.verifier_hold;
            const label = who === 'sponsor' ? 'Sponsor hold' : 'Verifier hold';
            return {
              label,
              value: who === hold.holder ? `${onOff(now)} now, ${onOff(hold.held)} after` : `${onOff(now)}, unchanged`,
            };
          })}
        />
      ) : null}

      {action === 'REPLACE_VERIFIER' ? (
        <Details
          rows={[
            named('New verifier', preview.new_verifier_wallet ?? 'Missing'),
            named('Current verifier', award.verifier_member.public_wallet),
          ]}
        />
      ) : null}

      {deploy ? (
        <>
          <Heading>Contract terms</Heading>
          <Details
            rows={[
              named('Sponsor', preview.signer),
              named('Recipient', deploy.recipient),
              named('Verifier', deploy.verifier),
              { label: 'Award amount', value: amount },
              { label: 'Token · native Testnet XLM', value: preview.token_id ?? 'Missing', mono: true },
              { label: 'Claim cutoff', value: fromSeconds(deploy.claim_deadline) },
              { label: 'Review cutoff', value: fromSeconds(deploy.review_deadline) },
              { label: 'Payout cutoff', value: fromSeconds(deploy.payout_deadline) },
              { label: 'Contract code hash', value: deploy.wasm_hash ?? 'None (local test server)', mono: true },
            ]}
          />
          <Body muted>
            {deploy.wasm_hash?.toLowerCase() === appWasmHash.toLowerCase()
              ? 'This is the contract code built into this app.'
              : 'This is not the contract code built into this app. The phone will refuse to sign it on Testnet.'}
          </Body>
        </>
      ) : null}

      {cutoffs.length ? <Details inline rows={cutoffs} /> : null}
      <Body muted>
        Your phone checks the transaction against these details and signs nothing else.
        {preview.mode === 'fakerpc' ? ' Local test server: nothing is sent to the Stellar network.' : ''}
      </Body>
      {children}
    </Screen>
  );
}
