import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as Clipboard from 'expo-clipboard';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';

import { Banner, Body, Button, Card, Details, ListRow, Loading, Notice, ProjectSummary, Screen } from '@/components/ui';
import { useAward } from '@/hooks/use-awards';
import { api, ApiError } from '@/lib/api/client';
import { activitySchema, operationSchema, type ChainPreview } from '@/lib/api/schemas';
import { formatTestnetXlm } from '@/lib/format/amount';
import { formatDeadline } from '@/lib/format/date';
import { actionName, statusLabel } from '@/screens/projects/labels';
import { back, IconTile, Unavailable } from '@/screens/projects/parts';

type Receipt = {
  id: string;
  status: string;
  action: string;
  awardId: string;
  hash: string | null;
  ledger: string | null;
  at?: string;
  amount: string | null;
  preview: ChainPreview | null;
  errorCode: string | null;
};

const MONEY = ['FUND', 'PAY', 'REFUND'];
const UNRESOLVED = ['SIGNED', 'SUBMITTED', 'UNKNOWN'];

// Used only after CONFIRMED_SUCCESS.
const DONE: Record<string, string> = {
  DEPLOY: 'Award deployed',
  FUND: 'Escrow funded',
  CANCEL: 'Award cancelled',
  SUBMIT: 'Evidence submitted',
  APPROVE: 'Evidence approved',
  REJECT: 'Submission rejected',
  REOPEN: 'Review reopened',
  SET_HOLD: 'Hold updated',
  REPLACE_VERIFIER: 'Verifier replaced',
  PAY: 'Payout receipt',
  REFUND: 'Refund confirmed',
  EXTEND_TTL: 'Storage extended',
};

/** The status route; a recipient may not read the sponsor's operation, so their copy comes from activity. */
async function loadReceipt(id: string): Promise<Receipt> {
  try {
    const op = await api(`/api/v1/operations/${encodeURIComponent(id)}/status`, operationSchema);
    const action = op.action ?? op.preview?.action ?? '';
    return {
      id: op.id,
      status: op.status,
      action,
      awardId: op.award_id ?? '',
      hash: op.tx_hash ?? null,
      ledger: op.ledger ?? null,
      at: op.created_at,
      amount: MONEY.includes(action) ? (op.preview?.amount_base_units ?? null) : null,
      preview: op.preview ?? null,
      errorCode: op.error_code ?? null,
    };
  } catch (error) {
    if (!(error instanceof ApiError && error.status === 404)) throw error;
    const item = (await api('/api/v1/activity', activitySchema)).items.find((i) => i.kind === 'chain' && i.id === id);
    if (!item) throw error;
    return {
      id: item.id,
      status: item.status,
      action: item.action,
      awardId: item.award_id,
      hash: item.tx_hash,
      ledger: item.ledger,
      at: item.at,
      amount: item.amount_base_units,
      preview: null,
      errorCode: null,
    };
  }
}

export default function ReceiptScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: ['receipt', id], queryFn: () => loadReceipt(id) });

  if (query.isPending) return <Loading />;
  if (!query.data) {
    if (query.error instanceof ApiError && query.error.status === 404) {
      return <Unavailable title="Receipt unavailable" message="This account cannot open the requested receipt." />;
    }
    return (
      <Screen header title="Receipt" footer={<Button title="Try again" onPress={() => query.refetch()} />}>
        <Notice tone="danger">{query.error?.message ?? 'Could not load this receipt.'}</Notice>
      </Screen>
    );
  }

  const check = async () => {
    await query.refetch();
    await Promise.all(['awards', 'award', 'activity'].map((key) => queryClient.invalidateQueries({ queryKey: [key] })));
  };
  return <Loaded receipt={query.data} checking={query.isRefetching} error={query.error?.message} onCheck={check} />;
}

function Loaded({
  receipt,
  checking,
  error,
  onCheck,
}: {
  receipt: Receipt;
  checking: boolean;
  error?: string;
  onCheck: () => void;
}) {
  const { data, isPending } = useAward(receipt.awardId);
  const [details, setDetails] = useState(false);
  const [copied, setCopied] = useState(false);

  const { action, preview, hash, ledger } = receipt;
  const confirmed = receipt.status === 'CONFIRMED_SUCCESS';
  const project = data?.program.title;
  const parties = data?.award.parties;
  const amount = receipt.amount ? formatTestnetXlm(receipt.amount) : null;
  const fake = preview?.mode === 'fakerpc';
  const network = fake ? 'Local test server' : 'Stellar Testnet';
  const recipientView = action === 'PAY' && !!data?.award.my_roles.includes('RECIPIENT');
  // 21 and 30 open with a summary; the full receipt (45) is one tap further.
  const summary = confirmed && !details && (recipientView || action === 'REFUND');

  const viewAward = () => router.dismissTo(`/awards/${receipt.awardId}`);
  const header = <Stack.Screen options={{ title: project ?? 'Receipt' }} />;
  const testNote = fake ? (
    <Notice tone="warning">Local test mode: this transaction was not sent to Stellar Testnet.</Notice>
  ) : null;
  const problem = error ? <Notice tone="danger">{error}</Notice> : null;
  const hashRow = hash ? { label: 'Transaction hash', value: hash, mono: true } : null;
  const copy = hash ? (
    <Button
      title={copied ? 'Transaction hash copied' : 'Copy transaction hash'}
      variant="link"
      onPress={async () => {
        await Clipboard.setStringAsync(hash);
        setCopied(true);
      }}
    />
  ) : null;

  // Which payout screen to show depends on the viewer's role: do not flash the wrong one.
  if (confirmed && action === 'PAY' && isPending) return <Loading />;

  if (!confirmed) {
    const status = statusLabel('chain', receipt.status);
    const open = UNRESOLVED.includes(receipt.status);
    return (
      <Screen
        header
        title={actionName(action)}
        refreshing={checking}
        onRefresh={onCheck}
        footer={
          <>
            {open ? <Button title="Check status" arrow loading={checking} onPress={onCheck} /> : null}
            <Button title="View award" variant={open ? 'link' : 'primary'} onPress={viewAward} />
          </>
        }>
        {header}
        <Banner tone={status.tone} title={status.label} />
        {testNote}
        {problem}
        <Details
          rows={[
            project ? { label: 'Project', value: project } : null,
            amount ? { label: 'Amount', value: amount } : null,
            { label: 'Operation', value: receipt.id, mono: true },
            hashRow,
            receipt.errorCode ? { label: 'Reason', value: receipt.errorCode } : null,
          ]}
        />
        <Body>
          {open
            ? 'This is not a receipt: the outcome is not confirmed. Do not start this step again.'
            : receipt.status === 'CONFIRMED_FAILED'
              ? 'This is not a receipt: the transaction failed and was not applied.'
              : 'This is not a receipt: nothing has been confirmed.'}
        </Body>
        {copy}
      </Screen>
    );
  }

  if (action === 'SUBMIT') {
    return (
      <Screen
        header
        title={DONE.SUBMIT}
        footer={
          <>
            <Button title="Back to project" arrow onPress={viewAward} />
            <Button title="Back" variant="link" onPress={back} />
          </>
        }>
        {header}
        <IconTile icon="check" />
        <Banner tone="success" title="Submitted" />
        {testNote}
        <Details
          rows={[
            preview?.evidence_revision
              ? {
                  label: 'Revision',
                  value: `${preview.evidence_revision} · ${preview.evidence_digest ?? ''}`,
                  mono: true,
                }
              : null,
            { label: 'Operation', value: receipt.id, mono: true },
            hashRow,
            ledger ? { label: 'Ledger', value: ledger } : null,
          ]}
        />
        {data?.award.status === 'SUBMITTED' ? (
          <Body>
            The verifier can now review this revision. The {formatTestnetXlm(data.amount_base_units)} remains in escrow.
          </Body>
        ) : null}
        {copy}
      </Screen>
    );
  }

  if (summary) {
    const refund = action === 'REFUND';
    return (
      <Screen
        header
        title={refund ? 'Refund confirmed' : 'Payment received'}
        subtitle={
          refund
            ? 'The escrow has been refunded to the original sponsor.'
            : `The payout has been received on your wallet on ${network}.`
        }
        footer={
          <>
            <Button title={refund ? 'View refund receipt' : 'View payout receipt'} onPress={() => setDetails(true)} />
            <Button title="Back to project" variant="secondary" onPress={viewAward} />
          </>
        }>
        {header}
        <Card tinted>
          <ListRow
            icon="check"
            title={refund ? 'Refunded' : amount ? `+${amount}` : 'Payment confirmed'}
            subtitle={
              refund
                ? `${amount ?? 'The escrow'} returned to ${parties?.sponsor.username ?? 'the sponsor'} on ${network}.`
                : network
            }
          />
        </Card>
        {testNote}
        <Details
          inline
          rows={[
            project ? { label: 'Project', value: project } : null,
            parties && !refund ? { label: 'From', value: parties.sponsor.username } : null,
            amount ? { label: 'Amount', value: amount } : null,
            ledger ? { label: 'Ledger', value: ledger } : null,
            receipt.at ? { label: 'Started', value: formatDeadline(receipt.at) } : null,
          ]}
        />
      </Screen>
    );
  }

  const money = action === 'PAY' || action === 'REFUND';
  const to = action === 'PAY' ? parties?.recipient : action === 'REFUND' ? parties?.sponsor : undefined;
  const title =
    action === 'REFUND'
      ? 'Refund receipt'
      : action === 'SET_HOLD' && typeof preview?.held === 'boolean'
        ? preview.held
          ? 'Hold placed'
          : 'Hold cleared'
        : (DONE[action] ?? 'Transaction receipt');

  return (
    <Screen
      header
      title={title}
      subtitle={`Confirmed on ${network}. You can open these details again from Activity.`}
      footer={
        <>
          <Button title="View in activity" variant="secondary" onPress={() => router.dismissTo('/activity')} />
          <Button title="Back to project" variant="link" onPress={viewAward} />
        </>
      }>
      {header}
      {testNote}
      {problem}
      <Details
        inline
        rows={[
          { label: 'Status', value: 'Confirmed', chip: 'success' },
          amount ? { label: 'Amount', value: amount } : null,
          { label: 'Network', value: network },
          ledger ? { label: 'Ledger', value: ledger } : null,
          receipt.at ? { label: 'Started', value: formatDeadline(receipt.at) } : null,
          preview ? { label: 'Maximum fee', value: formatTestnetXlm(preview.maximum_fee_base_units) } : null,
        ]}
      />
      {/* Full addresses and hashes need their own lines. */}
      <Details
        rows={[
          to?.public_wallet
            ? {
                label: action === 'PAY' ? `To (recipient) · ${to.username}` : `To (original sponsor) · ${to.username}`,
                value: to.public_wallet,
                mono: true,
              }
            : null,
          preview ? { label: 'Signer', value: preview.signer, mono: true } : null,
          { label: 'Operation', value: receipt.id, mono: true },
          hashRow,
        ]}
      />
      {copy}
      {project ? (
        <ProjectSummary
          title={project}
          detail={
            money && amount
              ? action === 'PAY'
                ? `Paid · ${amount} released`
                : `Refunded · ${amount} returned`
              : undefined
          }
        />
      ) : null}
    </Screen>
  );
}
