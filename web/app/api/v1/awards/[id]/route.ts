import { sql, withTransaction } from "@/lib/db";
import { jsonError, jsonOk, requireSameOrigin } from "@/lib/http";
import { loadProgramForUser, loadReplacementVerifierOptions } from "@/lib/awards/program";
import {
  listVisibleAwardsForUser,
  loadAppUserByAuthId,
  loadAwardMobileContext,
  loadEvidenceHistoryForUser,
  loadReviewNotesForUser,
  myRoles,
} from "@/lib/awards/queries";
import { badOrigin, forbidden, isUuid, notFound, requestAppUser, unauthenticated } from "@/lib/mobile";
import { getRequestAuthUser } from "@/lib/supabase/server";
import { AWARD_AMOUNT } from "@/lib/types";

/** One visible award with its program terms and evidence history (mobile app detail). */
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await getRequestAuthUser(request);
  const appUser = user && (await loadAppUserByAuthId(user.id));
  if (!appUser) return jsonError("UNAUTHENTICATED", 401);
  const { id } = await context.params;
  // shortcut: scans the user's visible awards (≤ a few dozen in the demo); add an id filter to the query if lists grow.
  const award = (await listVisibleAwardsForUser(appUser)).find((a) => a.id === id);
  if (!award) return jsonError("NOT_FOUND", 404);
  const program = await loadProgramForUser(award.program_id, appUser.id);
  if (!program) return jsonError("NOT_FOUND", 404);
  // Review actions must send the current contract version (expected_version).
  const [row] = (await sql()`
    select a.version::text as version, a.contract_id, a.verifier_member_id,
      su.username as sponsor_username, vu.username as verifier_username, ru.username as recipient_username
    from award a
    join program_member sm on sm.id = a.sponsor_member_id
    join program_member vm on vm.id = a.verifier_member_id
    join program_member rm on rm.id = a.recipient_member_id
    join app_user su on su.id = sm.user_id
    join app_user vu on vu.id = vm.user_id
    join app_user ru on ru.id = rm.user_id
    where a.id = ${id}
  `) as unknown as {
    version: string; contract_id: string | null; verifier_member_id: string;
    sponsor_username: string; verifier_username: string; recipient_username: string;
  }[];
  if (!row) return jsonError("NOT_FOUND", 404);
  const roles = myRoles(award, appUser.id);
  const candidates = roles.includes("SPONSOR")
    ? await loadReplacementVerifierOptions(
        award.program_id, row.verifier_member_id, award.sponsor_member.user_id, award.recipient_member.user_id,
      )
    : [];
  return jsonOk({
    award: {
      ...award,
      ...(await loadAwardMobileContext([id], appUser.id)).get(id),
      version: row.version,
      my_roles: roles,
      contract_id: row.contract_id,
      parties: {
        sponsor: { username: row.sponsor_username, public_wallet: award.sponsor_member.public_wallet },
        recipient: { username: row.recipient_username, public_wallet: award.recipient_member.public_wallet },
        verifier: { username: row.verifier_username, public_wallet: award.verifier_member.public_wallet },
      },
      replacement_candidates: candidates.map((c) => ({ member_id: c.id, username: c.username, public_wallet: c.wallet })),
    },
    program: {
      id: program.id,
      title: program.title,
      requirements_text: program.requirements_text,
      claim_deadline: program.claim_deadline,
      review_deadline: program.review_deadline,
      payout_deadline: program.payout_deadline,
    },
    amount_base_units: String(AWARD_AMOUNT),
    evidence: await loadEvidenceHistoryForUser(id, appUser),
    notes: await loadReviewNotesForUser(id, appUser),
  });
}

/**
 * Discard a draft that never reached the chain. The row is kept (hidden), so its history survives.
 * The row lock serialises against prepare, which locks the same award before reserving an operation.
 */
export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!requireSameOrigin(request)) return badOrigin();
  const user = await requestAppUser(request);
  if (!user) return unauthenticated();
  const { id } = await context.params;
  if (!isUuid(id)) return notFound();
  const result = await withTransaction(async (tx) => {
    const [award] = await tx`
      select a.status, a.contract_id, a.discarded_at,
        sm.user_id as sponsor_user_id, sm.active as sponsor_active,
        vm.user_id as verifier_user_id, rm.user_id as recipient_user_id
      from award a
      join program_member sm on sm.id = a.sponsor_member_id
      join program_member vm on vm.id = a.verifier_member_id
      join program_member rm on rm.id = a.recipient_member_id
      where a.id = ${id}
      for update of a`;
    if (!award || award.discarded_at) return "missing";
    if (award.sponsor_user_id !== user.id || !award.sponsor_active) {
      return [award.verifier_user_id, award.recipient_user_id].includes(user.id) ? "forbidden" : "missing";
    }
    if (award.status !== "CREATED" || award.contract_id) return "deployed";
    await tx`
      update chain_operation set status = 'ABANDONED', reserves_source = false,
        error_code = 'UNSIGNED_EXPIRED', last_checked_at = now()
      where award_id = ${id} and status in ('BUILDING', 'PREPARED') and expires_at <= now()
        and (signed_hash is null or signed_hash = '') and (signed_xdr is null or signed_xdr = '')`;
    const open = await tx`select 1 from chain_operation where award_id = ${id}
      and (status in ('BUILDING', 'PREPARED', 'SIGNED', 'SUBMITTED', 'UNKNOWN')
        or (action = 'DEPLOY' and status = 'CONFIRMED_SUCCESS'))
      limit 1`;
    if (open.length) return "open";
    await tx`update award set discarded_at = now() where id = ${id}`;
    return "ok";
  });
  if (result === "missing") return notFound();
  if (result === "forbidden") return forbidden();
  if (result === "deployed") return jsonError("NOT_A_DRAFT", 409, "Only an award that was never deployed can be discarded.");
  if (result === "open") return jsonError("UNRESOLVED_OPERATION", 409, "Finish or cancel the open transaction first.");
  return jsonOk({ id, discarded: true });
}
