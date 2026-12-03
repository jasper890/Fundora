// Plain words for each signed action. "What changes" follows contracts/award/src/lib.rs.
import type { ChainAction } from '@/lib/format/next-step';

type Copy = { title: string; sign: string; banner: string; checking: string; done: string; changes: string };

const COPY: Record<Exclude<ChainAction, 'SET_HOLD'>, Copy> = {
  DEPLOY: {
    title: 'Sign award deployment',
    sign: 'Sign deployment',
    banner: 'Deployment preview',
    checking: 'Checking award deployment',
    done: 'Award deployed',
    changes: 'Creates the award contract with the terms below. No award funds move; funding is a separate signature.',
  },
  FUND: {
    title: 'Fund the award',
    sign: 'Sign escrow funding',
    banner: 'Funding preview',
    checking: 'Checking escrow funding',
    done: 'Escrow funded',
    changes: 'Moves the award from your wallet into escrow. Evidence submission opens after this confirms.',
  },
  CANCEL: {
    title: 'Cancel unfunded award',
    sign: 'Sign unfunded cancellation',
    banner: 'Cancellation preview',
    checking: 'Checking unfunded cancellation',
    done: 'Award cancelled',
    changes: 'Cancels this unfunded award for good. No award funds move.',
  },
  SUBMIT: {
    title: 'Sign evidence submission',
    sign: 'Sign and submit',
    banner: 'Submission preview',
    checking: 'Checking submission',
    done: 'Evidence submitted',
    changes: 'Sends this evidence revision for review. Moves no award funds. Cancelling keeps the same draft.',
  },
  APPROVE: {
    title: 'Sign evidence approval',
    sign: 'Sign approval',
    banner: 'Approval preview',
    checking: 'Checking approval',
    done: 'Approval confirmed',
    changes: 'Records your approval of the current evidence. The sponsor can then release payment. Moves no funds.',
  },
  REJECT: {
    title: 'Reject revision',
    sign: 'Sign rejection',
    banner: 'Rejection preview',
    checking: 'Checking rejection',
    done: 'Rejection confirmed',
    changes: 'Prior approval clears after rejection confirms. Moves no funds.',
  },
  REOPEN: {
    title: 'Reopen evidence review',
    sign: 'Sign reopening',
    banner: 'Reopening preview',
    checking: 'Checking reopening',
    done: 'Review reopened',
    changes: 'The award returns to Submitted and any prior approval clears. Moves no funds.',
  },
  REPLACE_VERIFIER: {
    title: 'Replace verifier',
    sign: 'Sign verifier replacement',
    banner: 'Verifier replacement preview',
    checking: 'Checking verifier replacement',
    done: 'Verifier replaced',
    changes:
      'Prior approval and the former verifier’s hold clear. A sponsor hold stays. An approved or rejected award returns to Submitted. Moves no funds.',
  },
  PAY: {
    title: 'Sign payout',
    sign: 'Sign payout',
    banner: 'Payout preview',
    checking: 'Checking payout',
    done: 'Payment confirmed',
    changes: 'Releases the award from escrow to the recipient’s wallet. Signing does not complete the payment; confirmation does.',
  },
  REFUND: {
    title: 'Sign expiry refund',
    sign: 'Sign refund',
    banner: 'Payout cutoff passed',
    checking: 'Checking refund',
    done: 'Refund confirmed',
    changes: 'Returns the unpaid award from escrow to your sponsor wallet and closes the award.',
  },
};

export type Holder = 'sponsor' | 'verifier';

export function actionCopy(
  action: ChainAction,
  hold?: { holder: Holder; held: boolean; otherActive: boolean },
): Copy {
  if (action !== 'SET_HOLD') return COPY[action];
  const holder = hold?.holder ?? 'sponsor';
  const other = holder === 'sponsor' ? 'verifier' : 'sponsor';
  const held = !!hold?.held;
  return {
    title: held ? `Place ${holder} hold` : `Clear ${holder} hold?`,
    sign: held ? `Sign ${holder} hold` : `Sign clearing ${holder} hold`,
    banner: held ? `${holder === 'sponsor' ? 'Sponsor' : 'Verifier'} hold preview` : `Clear ${holder} hold preview`,
    checking: 'Checking hold change',
    done: 'Hold change confirmed',
    changes: held
      ? `After confirmation your ${holder} hold blocks approval and payout. The ${other} flag stays as it is. An expiry refund is not blocked.`
      : `After confirmation only your ${holder} flag clears.${
          hold?.otherActive ? ` The ${other} hold continues to block approval and payout.` : ''
        }`,
  };
}
