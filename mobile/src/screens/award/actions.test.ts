import type { AwardDetail } from '@/lib/api/schemas';

import { allowedActions, sameFiles, storedDraft } from './actions';

const member = (role: string) => ({ user_id: role, role, active: true, public_wallet: 'G' });
const program = {
  id: 'p',
  title: 't',
  requirements_text: 'r',
  claim_deadline: '2026-12-10T00:00:00Z',
  review_deadline: '2026-12-11T00:00:00Z',
  payout_deadline: '2026-12-12T00:00:00Z',
};
const evidence = [{ id: 'e', revision: 1, digest: 'd', explanation: '', source_ref: '', created_at: '', files: [] }];
const now = Date.parse('2026-12-01T00:00:00Z');
const late = Date.parse('2026-12-13T00:00:00Z');

function input(role: 'SPONSOR' | 'VERIFIER' | 'RECIPIENT', patch: Partial<AwardDetail['award']> = {}) {
  const award: AwardDetail['award'] = {
    id: 'a',
    program_id: 'p',
    recipient_username: 'r',
    status: 'SUBMITTED',
    last_confirmed_ledger: 5,
    sponsor_hold: false,
    verifier_hold: false,
    evidence_revision: 1,
    evidence_digest: 'd',
    verifier_sync_required: false,
    sponsor_member: member('SPONSOR'),
    verifier_member: member('VERIFIER'),
    recipient_member: member('RECIPIENT'),
    latest_evidence: null,
    unresolved_operation: false,
    my_roles: [role],
    version: '3',
    replacement_candidates: [],
    ...patch,
  };
  return { award, program, evidence };
}

const offered = (data: ReturnType<typeof input>, at = now) =>
  Object.entries(allowedActions(data, at))
    .filter(([, yes]) => yes)
    .map(([name]) => name)
    .sort();

test('each role gets only its own actions on a submitted award', () => {
  expect(offered(input('VERIFIER'))).toEqual(['approve', 'hold', 'reject', 'requestChanges']);
  expect(offered(input('RECIPIENT'))).toEqual(['addEvidence', 'dispute']);
  expect(offered(input('SPONSOR'))).toEqual(['hold']);
});

test('a hold blocks approval and payment but not rejection or evidence', () => {
  expect(offered(input('VERIFIER', { sponsor_hold: true }))).toEqual(['hold', 'reject', 'requestChanges']);
  expect(offered(input('SPONSOR', { status: 'APPROVED', verifier_hold: true }))).toEqual(['hold']);
  expect(offered(input('SPONSOR', { status: 'APPROVED' }))).toEqual(['hold', 'pay']);
  expect(offered(input('RECIPIENT', { sponsor_hold: true }))).toContain('addEvidence');
});

test('after the payout deadline only the refund and holds remain for the sponsor', () => {
  expect(offered(input('SPONSOR', { status: 'APPROVED' }), late)).toEqual(['hold', 'refund', 'refundQuestion']);
  expect(offered(input('VERIFIER'), late)).toEqual(['hold', 'requestChanges']);
});

test('an unresolved transaction removes every action that would start another', () => {
  const open = { unresolved_operation: true };
  expect(offered(input('VERIFIER', open))).toEqual(['requestChanges']);
  expect(offered(input('SPONSOR', { ...open, status: 'APPROVED' }), late)).toEqual(['refundQuestion']);
});

test('unfunded awards: deploy before deployment, fund or cancel after, cancel only once claims close', () => {
  const draft = { status: 'CREATED', last_confirmed_ledger: null, contract_id: null };
  expect(offered(input('SPONSOR', draft))).toEqual(['deploy']);
  expect(offered(input('SPONSOR', { status: 'CREATED' }))).toEqual(['cancel', 'fund']);
  expect(offered(input('SPONSOR', { status: 'CREATED' }), Date.parse('2026-12-10T00:00:01Z'))).toEqual(['cancel']);
});

test('an uploaded unsigned revision is signed, not replaced', () => {
  const data = input('RECIPIENT', { status: 'FUNDED', verifier_sync_required: true });
  expect(storedDraft(data)?.revision).toBe(1);
  expect(offered(data)).toEqual(['submit']);
});

test('local drafts count as stored only when names and sizes all match', () => {
  const stored = [{ filename: 'photo-1.jpg', size: 10 }];
  expect(sameFiles(stored, [{ name: 'photo-1.jpg', size: 10 }])).toBe(true);
  expect(sameFiles(stored, [{ name: 'photo-1.jpg', size: 11 }])).toBe(false);
  expect(sameFiles(stored, [])).toBe(false);
});
