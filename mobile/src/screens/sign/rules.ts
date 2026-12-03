// The decisions behind the signing screens, kept free of React so they can be tested.
import type { AwardDetail, ChainPreview } from '@/lib/api/schemas';
import type { ChainAction } from '@/lib/format/next-step';

const ACTIONS: Record<ChainAction, true> = {
  DEPLOY: true,
  FUND: true,
  CANCEL: true,
  SUBMIT: true,
  APPROVE: true,
  REJECT: true,
  REOPEN: true,
  SET_HOLD: true,
  REPLACE_VERIFIER: true,
  PAY: true,
  REFUND: true,
};
export const isChainAction = (action: string | null | undefined): action is ChainAction =>
  !!action && Object.hasOwn(ACTIONS, action);

/** What the person picked on the way here (route params). */
export type Choice = { held?: boolean; wallet?: string };

export function choiceFrom(data: AwardDetail, held?: string, member?: string): Choice {
  return {
    held: held === 'true' ? true : held === 'false' ? false : undefined,
    wallet: data.award.replacement_candidates.find((c) => c.member_id === member)?.public_wallet,
  };
}

/** Body of POST prepare/:action (web/lib/chain/intent.ts), or why nothing can be prepared. */
export function prepareBody(
  action: ChainAction,
  data: AwardDetail,
  held?: string,
  member?: string,
): { body: { expected_version?: string; params: Record<string, unknown> } } | { problem: string } {
  const expected_version = data.award.version;
  const choice = choiceFrom(data, held, member);
  switch (action) {
    case 'DEPLOY':
      return { body: { params: {} } };
    case 'SUBMIT': {
      const evidence_id = data.evidence[0]?.id;
      return evidence_id ? { body: { expected_version, params: { evidence_id } } } : { problem: 'Add evidence before submitting.' };
    }
    case 'SET_HOLD':
      return choice.held === undefined
        ? { problem: 'Choose on Award holds whether to set or clear your hold.' }
        : { body: { expected_version, params: { held: choice.held } } };
    case 'REPLACE_VERIFIER':
      return choice.wallet
        ? { body: { expected_version, params: { new_verifier_member_id: member } } }
        : { problem: 'That verifier is no longer available. Choose again.' };
    default:
      return { body: { expected_version, params: {} } };
  }
}

/** Why this preview is not the thing the person asked for; null when it is. */
export function mismatchReason(preview: ChainPreview, action: ChainAction, choice: Choice): string | null {
  if (preview.action !== action) return 'The server prepared a different action than the one you chose.';
  if (action === 'SET_HOLD' && (choice.held === undefined || preview.held !== choice.held)) {
    return 'The server prepared a different hold change than the one you chose.';
  }
  if (action === 'REPLACE_VERIFIER' && (!choice.wallet || preview.new_verifier_wallet !== choice.wallet)) {
    return 'The server prepared a different verifier wallet than the one you chose.';
  }
  return null;
}

/**
 * Expiry (unix seconds) read from the unsigned envelope itself, so it is the one that gets signed. The server
 * preview carries no expiry. Layout: TransactionV1Envelope up to its time bounds. Null if it is anything else.
 */
export function expiryOf(unsignedXdr: string | null | undefined): number | null {
  try {
    const bytes = Uint8Array.from(atob(unsignedXdr ?? ''), (c) => c.charCodeAt(0));
    const view = new DataView(bytes.buffer);
    // envelope type, source key type, 32-byte key, fee, sequence number, precondition type.
    if (view.getUint32(0) !== 2 || view.getUint32(4) !== 0) return null;
    const condition = view.getUint32(52);
    // 1 = time bounds; 2 = v2, which starts with an optional time bounds.
    const bounds = condition === 1 ? 56 : condition === 2 && view.getUint32(56) === 1 ? 60 : null;
    if (bounds === null) return null;
    const max = Number(view.getBigUint64(bounds + 8));
    return max > 0 ? max : null;
  } catch {
    return null;
  }
}

/** The network keeps 1 XLM of a plain account untouchable. */
const RESERVE = BigInt(10_000_000);

/**
 * What the signer's wallet is missing for the fee ceiling (plus the award when funding), or null if it has enough.
 * shortcut: assumes no extra account entries raise the reserve; the network still rejects a short wallet.
 */
export function shortfall(
  balance: string | null,
  preview: ChainPreview,
): { balance: string; needed: string; short: string } | null {
  const have = BigInt(balance ?? '0');
  const needed =
    BigInt(preview.maximum_fee_base_units) +
    (preview.action === 'FUND' ? BigInt(preview.amount_base_units) : BigInt(0)) +
    RESERVE;
  return have >= needed ? null : { balance: String(have), needed: String(needed), short: String(needed - have) };
}

export type RefundCheck = { label: string; ok: boolean };

/** Mirrors the contract's `refund` rules for display; the server and contract decide. Holds do not block it. */
export function refundChecks(data: AwardDetail, now = Date.now()): RefundCheck[] {
  const { award, program } = data;
  return [
    { label: 'You are this award’s sponsor', ok: award.my_roles.includes('SPONSOR') },
    // Strictly after, as in the contract.
    { label: 'Payout cutoff has passed', ok: now > new Date(program.payout_deadline).getTime() },
    {
      label: 'Escrow is funded and unpaid',
      ok: ['FUNDED', 'SUBMITTED', 'APPROVED', 'REJECTED'].includes(award.status),
    },
    { label: 'No transaction is still unresolved', ok: !award.unresolved_operation },
  ];
}
