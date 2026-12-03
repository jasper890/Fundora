// Pure wording and checks for the projects, invites, activity and receipt screens.
import type { ActivityItem, Invite } from '@/lib/api/schemas';
import { formatTestnetXlm } from '@/lib/format/amount';
import type { Tone } from '@/lib/format/status';

// Noun phrases only: a title must never claim success before the chain confirms it.
const CHAIN: Record<string, string> = {
  DEPLOY: 'Award deployment',
  FUND: 'Escrow funding',
  CANCEL: 'Award cancellation',
  SUBMIT: 'Evidence submission',
  APPROVE: 'Evidence approval',
  REJECT: 'Evidence rejection',
  REOPEN: 'Review reopening',
  SET_HOLD: 'Hold change',
  REPLACE_VERIFIER: 'Verifier replacement',
  PAY: 'Payout',
  REFUND: 'Refund',
  EXTEND_TTL: 'Storage extension',
};
const REVIEW: Record<string, string> = {
  APPROVE: 'Approval note',
  REJECT: 'Rejection note',
  REOPEN: 'Reopening note',
  REQUEST_CHANGES: 'Change request',
  DISPUTE: 'Dispute',
};

export function actionName(action: string | undefined, kind: ActivityItem['kind'] = 'chain'): string {
  return (kind === 'review' ? REVIEW : CHAIN)[action ?? ''] ?? 'Transaction';
}

export function statusLabel(kind: ActivityItem['kind'], status: string): { label: string; tone: Tone } {
  if (kind === 'review') {
    if (status === 'CONFIRMED') return { label: 'Recorded', tone: 'neutral' };
    if (status === 'FAILED') return { label: 'Failed', tone: 'danger' };
    return { label: 'Pending', tone: 'warning' };
  }
  switch (status) {
    case 'CONFIRMED_SUCCESS':
      return { label: 'Confirmed', tone: 'success' };
    case 'CONFIRMED_FAILED':
      return { label: 'Failed', tone: 'danger' };
    case 'SIGNED':
      return { label: 'Signed, not confirmed', tone: 'warning' };
    case 'SUBMITTED':
      return { label: 'Not confirmed yet', tone: 'warning' };
    case 'BUILDING':
    case 'PREPARED':
      return { label: 'Not signed', tone: 'neutral' };
    case 'ABANDONED':
      return { label: 'Not sent', tone: 'neutral' };
    default:
      return { label: 'Outcome unknown', tone: 'warning' };
  }
}

/** The +/− sign appears only once the money actually moved. */
export function activityAmount(item: Pick<ActivityItem, 'amount_base_units' | 'direction' | 'status'>) {
  if (!item.amount_base_units || item.status === 'CONFIRMED_FAILED') return undefined;
  const amount = formatTestnetXlm(item.amount_base_units);
  if (item.status !== 'CONFIRMED_SUCCESS' || item.direction === 'none') return amount;
  return `${item.direction === 'in' ? '+' : '−'}${amount}`;
}

// shortcut: assumes the 1 XLM minimum of an account with no trustlines; read subentries if wallets ever hold more.
const RESERVE = BigInt(10_000_000);

/** `balance`: base units, null when the account does not exist, undefined while unknown. */
export function walletState(balance: string | null | undefined, needed = '0'): { ready: boolean; text: string } {
  if (balance === undefined) return { ready: false, text: 'Balance not checked' };
  if (balance === null) return { ready: false, text: 'Not funded on Testnet' };
  const holds = `holds ${formatTestnetXlm(balance)}`;
  return BigInt(balance) > RESERVE + BigInt(needed)
    ? { ready: true, text: `Funded · ${holds}` }
    : { ready: false, text: `Needs more Testnet XLM · ${holds}` };
}

/** Same order the server enforces: now < claim < review < payout. */
export function deadlineError(claim?: Date, review?: Date, payout?: Date, now = Date.now()): string | null {
  if (!claim || !review || !payout) return 'Choose all three cutoffs.';
  return now < claim.getTime() && claim < review && review < payout
    ? null
    : 'Cutoffs must be in the future and in order: claim, review, then payout.';
}

/** The day from the date dialog, the clock time from the time dialog. */
export function combineDateTime(day: Date, time: Date): Date {
  return new Date(day.getFullYear(), day.getMonth(), day.getDate(), time.getHours(), time.getMinutes());
}

export const INVITE_STATUS: Record<Invite['status'], string> = {
  pending: 'Invited · not accepted yet',
  redeemed: 'Accepted · wallet not proven yet',
  awaiting_staff: 'Waiting for staff to confirm the appointment',
  active: 'Accepted · wallet proven',
  expired: 'Invitation expired',
};

export const ROLE_NAME = { SPONSOR: 'Sponsor', VERIFIER: 'Verifier', RECIPIENT: 'Recipient' } as const;
