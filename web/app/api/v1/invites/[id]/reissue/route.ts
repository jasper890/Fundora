import { withTransaction } from "@/lib/db";
import { jsonError, jsonOk, requireSameOrigin } from "@/lib/http";
import {
  badOrigin, hashCode, INVITE_TTL_MS, isProgramSponsor, isUuid, newCode, notFound, requestAppUser, unauthenticated,
} from "@/lib/mobile";

/** New code for an unfinished invite. Whoever redeemed the old one loses the claim. */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!requireSameOrigin(request)) return badOrigin();
  const { id } = await context.params;
  const user = await requestAppUser(request);
  if (!user) return unauthenticated();
  if (!isUuid(id)) return notFound();
  const code = newCode();
  const expires = new Date(Date.now() + INVITE_TTL_MS);
  const result = await withTransaction(async (tx) => {
    const [invite] = await tx`select id, program_id, member_id from program_invite where id = ${id} for update`;
    // Same answer for a missing invite and someone else's.
    if (!invite || !(await isProgramSponsor(tx, String(invite.program_id), user.id))) return "missing";
    if (invite.member_id) return "used";
    await tx`update program_invite set code_hash = ${hashCode(code)}, expires_at = ${expires},
      redeemed_by = null, redeemed_at = null, public_wallet = null, proved_at = null where id = ${id}`;
    await tx`delete from wallet_challenge where invite_id = ${id}`;
    return "ok";
  });
  if (result === "missing") return notFound();
  if (result === "used") return jsonError("INVITE_COMPLETE", 409, "This invite is already complete.");
  return jsonOk({ id, code, expires_at: expires.toISOString() });
}
