import type { AwardDetail } from '@/lib/api/schemas';

type Input = Pick<AwardDetail, 'award' | 'program' | 'evidence'>;

/**
 * What the viewer may do right now, mirroring web/lib/chain/state.ts, the contract and the API role checks.
 * Chain actions additionally need the phone wallet to be the viewer's award wallet (checked by the screen).
 */
export function allowedActions({ award, program, evidence }: Input, now = Date.now()) {
  const sponsor = award.my_roles.includes('SPONSOR');
  const verifier = award.my_roles.includes('VERIFIER');
  const recipient = award.my_roles.includes('RECIPIENT');
  const { status } = award;
  const deployed = !!award.last_confirmed_ledger;
  // A deployed contract with nothing unresolved: the precondition of every later chain action.
  const ready = deployed && !award.unresolved_operation;
  const within = (deadline: string) => now <= Date.parse(deadline);
  const escrowed = ['FUNDED', 'SUBMITTED', 'APPROVED', 'REJECTED'].includes(status);
  const collecting = status === 'FUNDED' || status === 'SUBMITTED';
  const held = award.sponsor_hold || award.verifier_hold;
  const reviewed = evidence.length > 0;
  const reviewing = verifier && ready && reviewed && within(program.review_deadline);
  const refundDue = sponsor && deployed && escrowed && !within(program.payout_deadline);

  return {
    deploy:
      sponsor &&
      !deployed &&
      !award.contract_id &&
      status === 'CREATED' &&
      !award.unresolved_operation &&
      now < Date.parse(program.claim_deadline),
    fund: sponsor && ready && status === 'CREATED' && within(program.claim_deadline),
    cancel: sponsor && ready && status === 'CREATED',
    submit: recipient && ready && collecting && within(program.claim_deadline) && !!storedDraft({ award, evidence }),
    addEvidence: recipient && ready && collecting && within(program.claim_deadline) && !award.verifier_sync_required,
    approve: reviewing && status === 'SUBMITTED' && !held,
    reject: reviewing && (status === 'SUBMITTED' || status === 'APPROVED'),
    reopen: reviewing && (status === 'REJECTED' || status === 'APPROVED'),
    // Off-chain notes: no signature, so an unresolved transaction does not block them.
    requestChanges: verifier && reviewed && status === 'SUBMITTED',
    dispute: recipient && reviewed && (status === 'SUBMITTED' || status === 'REJECTED'),
    hold: (sponsor || verifier) && ready && escrowed,
    replaceVerifier:
      sponsor &&
      ready &&
      (escrowed || status === 'CREATED') &&
      within(program.review_deadline) &&
      award.replacement_candidates.length > 0,
    pay: sponsor && ready && status === 'APPROVED' && !held && within(program.payout_deadline) && !award.verifier_sync_required,
    refund: refundDue && !award.unresolved_operation,
    refundQuestion: refundDue,
  };
}

/** The uploaded revision that still waits for the recipient's signature, if there is one. */
export function storedDraft({ award, evidence }: Pick<AwardDetail, 'award' | 'evidence'>) {
  const latest = evidence[0];
  return award.verifier_sync_required && latest && latest.revision === award.evidence_revision ? latest : null;
}

/** True when the stored revision holds exactly these local files, so the phone copies are safe to delete. */
export function sameFiles(stored: { filename: string; size: number }[], local: { name: string; size: number }[]) {
  const key = (name: string, size: number) => `${name}:${size}`;
  const have = stored.map((f) => key(f.filename, f.size)).sort();
  const want = local.map((f) => key(f.name, f.size)).sort();
  return have.length === want.length && have.every((v, i) => v === want[i]);
}

export const shortDigest = (digest: string) => (digest.length > 12 ? `${digest.slice(0, 4)}…${digest.slice(-4)}` : digest);
