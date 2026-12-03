// Checking, failed, unknown and confirmed views of one operation (DEPLOY-CHECK … 20 51 41 44 OP-UNKNOWN).
// Success wording only for CONFIRMED_SUCCESS; nothing here starts a second transaction while one is unresolved.
import { router, type Href } from 'expo-router';

import { Banner, Body, Button, Details, ListRow, Notice, Screen } from '@/components/ui';
import type { AwardDetail, Operation, OpStatus } from '@/lib/api/schemas';
import { formatTestnetXlm } from '@/lib/format/amount';
import { formatDeadline } from '@/lib/format/date';
import type { ChainAction } from '@/lib/format/next-step';

import { actionCopy } from './copy';
import { holdContext, walletName } from './review';

const onOff = (held: boolean) => (held ? 'Active' : 'Clear');

export function OperationStatus({
  action,
  op,
  latest,
  current,
  data,
  error,
  checking,
  onCheck,
  onReviewAgain,
}: {
  action: ChainAction;
  op: Operation;
  /** The latest answer from /operations/:id/status, once there is one. */
  latest: Operation | undefined;
  current: OpStatus;
  data: AwardDetail;
  error: string | null;
  checking: boolean;
  onCheck: () => void;
  /** Set only when the server says it never received the signature. */
  onReviewAgain: (() => void) | null;
}) {
  const preview = latest?.preview ?? op.preview;
  const hold = holdContext(data, preview);
  const copy = actionCopy(action, hold);
  const fake = preview?.mode === 'fakerpc';
  const success = current === 'CONFIRMED_SUCCESS';
  const failed = current === 'CONFIRMED_FAILED';
  const unresolved = !success && !failed && current !== 'ABANDONED' && !onReviewAgain;
  const noun = action === 'PAY' ? 'Payout' : action === 'REFUND' ? 'Refund' : 'Transaction';

  const title = success
    ? copy.done
    : failed
      ? `${noun} failed`
      : current === 'ABANDONED'
        ? 'Transaction cancelled'
        : onReviewAgain
          ? 'Signature not received'
          : current === 'UNKNOWN'
            ? `${noun} outcome unknown`
            : copy.checking;

  const wallet = (address: string) => {
    const name = walletName(data, address);
    return name ? `${address} (${name})` : address;
  };
  const destination =
    action === 'FUND'
      ? preview?.contract_id
      : action === 'PAY' && preview?.recipient
        ? wallet(preview.recipient)
        : action === 'REFUND' && preview
          ? wallet(preview.signer)
          : null;

  const close = <Button title={unresolved ? 'Back' : 'Done'} variant="link" onPress={() => router.back()} />;
  const receipt = (variant: 'primary' | 'secondary') => (
    <Button title="View receipt" variant={variant} onPress={() => router.push(`/receipts/${op.id}` as Href)} />
  );

  return (
    <Screen
      header
      title={title}
      footer={
        success ? (
          <>
            {action === 'DEPLOY' ? (
              <Button
                title="Continue to funding"
                arrow
                onPress={() =>
                  router.replace({ pathname: '/awards/[id]/sign', params: { id: data.award.id, action: 'FUND' } })
                }
              />
            ) : null}
            {receipt(action === 'DEPLOY' ? 'secondary' : 'primary')}
            {close}
          </>
        ) : onReviewAgain ? (
          <>
            <Button title="Review again" onPress={onReviewAgain} />
            {close}
          </>
        ) : unresolved ? (
          <>
            <Button title="Check status" loading={checking} onPress={onCheck} />
            {close}
          </>
        ) : (
          <Button title="Back to award" onPress={() => router.back()} />
        )
      }>
      {success ? (
        <Banner tone="success" title={fake ? 'Confirmed by the local test server' : 'Confirmed on Stellar Testnet'}>
          {fake ? 'No Testnet transaction was sent.' : undefined}
        </Banner>
      ) : failed ? (
        <Banner tone="danger" title="Transaction failed">
          It failed on Stellar Testnet. The award did not change.
        </Banner>
      ) : current === 'ABANDONED' ? (
        <Banner title="Nothing was sent">This transaction was cancelled.</Banner>
      ) : onReviewAgain ? (
        <Banner tone="warning" title="Nothing was sent">
          Fundora did not receive your signature. The same preview is still open.
        </Banner>
      ) : current === 'UNKNOWN' ? (
        <Banner tone="warning" title="Outcome not confirmed yet">
          We keep checking Stellar. Do not sign again.
        </Banner>
      ) : current === 'BUILDING' ? (
        <Banner tone="warning" title="Preparing the transaction…" />
      ) : (
        <Banner tone="warning" title="Checking">
          Sent. Waiting for Testnet to confirm. This usually takes a few seconds.
        </Banner>
      )}

      <Details
        rows={[
          { label: 'Operation', value: op.id, mono: true },
          { label: 'Transaction hash', value: latest?.tx_hash ?? 'Not available yet', mono: true },
          latest?.ledger ? { label: 'Ledger', value: latest.ledger } : null,
          latest?.created_at ? { label: 'Prepared', value: formatDeadline(latest.created_at) } : null,
          preview ? { label: 'Signer', value: wallet(preview.signer), mono: true } : null,
          destination ? { label: 'Destination', value: destination, mono: true } : null,
          destination && preview ? { label: 'Amount', value: formatTestnetXlm(preview.amount_base_units) } : null,
          preview ? { label: 'Maximum network fee', value: formatTestnetXlm(preview.maximum_fee_base_units) } : null,
          preview?.evidence_revision && ['SUBMIT', 'APPROVE', 'REJECT', 'REOPEN'].includes(action)
            ? { label: 'Evidence revision', value: String(preview.evidence_revision) }
            : null,
          action === 'REPLACE_VERIFIER' && preview?.new_verifier_wallet
            ? { label: 'New verifier', value: wallet(preview.new_verifier_wallet), mono: true }
            : null,
          action === 'SET_HOLD' ? { label: 'Confirmed sponsor hold', value: onOff(data.award.sponsor_hold) } : null,
          action === 'SET_HOLD' ? { label: 'Confirmed verifier hold', value: onOff(data.award.verifier_hold) } : null,
          action === 'SET_HOLD' && unresolved
            ? { label: 'Pending change', value: `${hold.held ? 'Set' : 'Clear'} ${hold.holder} hold` }
            : null,
          latest?.error_code ? { label: 'Reason code', value: latest.error_code } : null,
        ]}
      />

      {unresolved ? <Body muted>You can close this and check the same transaction again from the award.</Body> : null}
      {failed ? <Notice>Open the award to see what is allowed now before preparing a new transaction.</Notice> : null}
      {action === 'PAY' && current === 'UNKNOWN' && data.award.my_roles.includes('SPONSOR') ? (
        <ListRow
          icon="lock"
          title="Refund eligibility"
          subtitle="A refund opens only after the payout cutoff and once nothing is unresolved"
          onPress={() => router.push(`/awards/${data.award.id}/refund` as Href)}
        />
      ) : null}
      {error ? <Notice tone="danger">{error}</Notice> : null}
    </Screen>
  );
}
