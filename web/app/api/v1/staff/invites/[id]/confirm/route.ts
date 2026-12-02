import { withTransaction } from "@/lib/db";
import { jsonError, jsonOk, requireSameOrigin } from "@/lib/http";
import { badOrigin, forbidden, isUuid, notFound, requestAppUser, unauthenticated } from "@/lib/mobile";

const conflict = () =>
  jsonError("NOT_AWAITING_STAFF", 409, "This invite is not waiting for confirmation.");
const taken = () =>
  jsonError("WALLET_IN_USE", 409, "That account or wallet is already part of this program.");

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!requireSameOrigin(request)) return badOrigin();
  const user = await requestAppUser(request);
  if (!user) return unauthenticated();
  if (!user.is_staff) return forbidden();
  const { id } = await context.params;
  if (!isUuid(id)) return notFound();
  try {
    const result = await withTransaction(async (tx) => {
      const [invite] = await tx`
        select id, program_id, role, redeemed_by, public_wallet, proved_at, member_id
        from program_invite where id = ${id} for update`;
      if (!invite) return "missing";
      if (invite.role !== "VERIFIER" || !invite.proved_at || invite.member_id) return "conflict";
      // Nobody confirms their own appointment.
      if (invite.redeemed_by === user.id) return "self";
      const active = await tx`select 1 from app_user where id = ${invite.redeemed_by} and is_active = true`;
      if (!active.length) return "conflict";
      const [member] = await tx`insert into program_member (program_id, user_id, role, public_wallet)
        values (${invite.program_id}, ${invite.redeemed_by}, 'VERIFIER', ${invite.public_wallet}) returning id`;
      await tx`update program set verifier_user_id = coalesce(verifier_user_id, ${invite.redeemed_by})
        where id = ${invite.program_id}`;
      await tx`update program_invite set member_id = ${member.id}, confirmed_by = ${user.id}, confirmed_at = now()
        where id = ${id}`;
      return "ok";
    });
    if (result === "missing") return notFound();
    if (result === "conflict") return conflict();
    if (result === "self") return forbidden();
    return jsonOk({ status: "active" });
  } catch (error) {
    if ((error as { code?: string }).code === "23505") return taken();
    console.error("verifier confirmation failed");
    return jsonError("SERVER_ERROR", 500, "Something went wrong. Try again.");
  }
}
