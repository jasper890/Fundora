import type { AwardDetail, ChainPreview } from '@/lib/api/schemas';

import { choiceFrom, expiryOf, mismatchReason, prepareBody, refundChecks, shortfall } from './rules';

const data = {
  award: {
    version: '3',
    status: 'APPROVED',
    my_roles: ['SPONSOR'],
    unresolved_operation: false,
    replacement_candidates: [{ member_id: 'm2', username: 'v2', public_wallet: 'GNEW' }],
  },
  program: { payout_deadline: '2026-12-12T00:00:00Z' },
  evidence: [{ id: 'e1' }],
} as unknown as AwardDetail;

const preview = (over: Partial<ChainPreview>) =>
  ({ action: 'PAY', amount_base_units: '200000000', maximum_fee_base_units: '1000', ...over }) as ChainPreview;

test('prepare bodies carry exactly the parameters each action takes', () => {
  expect(prepareBody('DEPLOY', data)).toEqual({ body: { params: {} } });
  expect(prepareBody('SUBMIT', data)).toEqual({ body: { expected_version: '3', params: { evidence_id: 'e1' } } });
  expect(prepareBody('SET_HOLD', data, 'false')).toEqual({ body: { expected_version: '3', params: { held: false } } });
  expect(prepareBody('REPLACE_VERIFIER', data, undefined, 'm2')).toEqual({
    body: { expected_version: '3', params: { new_verifier_member_id: 'm2' } },
  });
  expect(prepareBody('PAY', data)).toEqual({ body: { expected_version: '3', params: {} } });
  expect(prepareBody('SET_HOLD', data, 'yes')).toHaveProperty('problem');
  expect(prepareBody('REPLACE_VERIFIER', data, undefined, 'gone')).toHaveProperty('problem');
});

test('a preview that differs from the choice is refused', () => {
  expect(mismatchReason(preview({}), 'PAY', {})).toBeNull();
  expect(mismatchReason(preview({ action: 'REFUND' }), 'PAY', {})).not.toBeNull();
  const hold = preview({ action: 'SET_HOLD', held: true });
  expect(mismatchReason(hold, 'SET_HOLD', choiceFrom(data, 'true'))).toBeNull();
  expect(mismatchReason(hold, 'SET_HOLD', choiceFrom(data, 'false'))).not.toBeNull();
  expect(mismatchReason(hold, 'SET_HOLD', {})).not.toBeNull();
  const swap = preview({ action: 'REPLACE_VERIFIER', new_verifier_wallet: 'GNEW' });
  expect(mismatchReason(swap, 'REPLACE_VERIFIER', choiceFrom(data, undefined, 'm2'))).toBeNull();
  expect(mismatchReason({ ...swap, new_verifier_wallet: 'GEVIL' }, 'REPLACE_VERIFIER', { wallet: 'GNEW' })).not.toBeNull();
  expect(mismatchReason({ ...swap, new_verifier_wallet: null }, 'REPLACE_VERIFIER', {})).not.toBeNull();
});

test('expiry is read from the envelope', () => {
  // @stellar/stellar-sdk TransactionBuilder with maxTime 1800000000.
  const xdr =
    'AAAAAgAAAACKiOPddAnxlf1S2y08ul1yymcJvx2UEhvzdIgBtA9vXAAAAGQAAAAAAAAAAgAAAAEAAAAAAAAAAAAAAABrSdIAAAAAAAAAAAEAAAAAAAAACwAAAAAAAAAFAAAAAAAAAAA=';
  expect(expiryOf(xdr)).toBe(1800000000);
  expect(expiryOf('placeholder-envelope')).toBeNull();
  expect(expiryOf(null)).toBeNull();
});

test('shortfall counts the reserve, the fee ceiling and, when funding, the award', () => {
  expect(shortfall('10001000', preview({}))).toBeNull();
  expect(shortfall('10000999', preview({}))?.short).toBe('1');
  expect(shortfall('10001000', preview({ action: 'FUND' }))?.short).toBe('200000000');
  expect(shortfall(null, preview({}))?.needed).toBe('10001000');
});

test('refund needs the cutoff strictly passed and nothing unresolved', () => {
  const cutoff = Date.parse('2026-12-12T00:00:00Z');
  expect(refundChecks(data, cutoff + 1).every((c) => c.ok)).toBe(true);
  expect(refundChecks(data, cutoff).every((c) => c.ok)).toBe(false);
  const open = { ...data, award: { ...data.award, unresolved_operation: true } };
  expect(refundChecks(open, cutoff + 1).every((c) => c.ok)).toBe(false);
});
