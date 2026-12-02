import { z } from "zod";
import { withTransaction } from "@/lib/db";
import { jsonError, jsonOk, requireSameOrigin } from "@/lib/http";
import {
  badOrigin, consumeWalletChallenge, invalidBody, inviteExpired, isUuid, notFound, requestAppUser,
  unauthenticated, type InviteState,
} from "@/lib/mobile";

const Body = z.strictObject({ public_wallet: z.string().length(56), signature: z.string().min(1).max(200) });

const FAILURES = {
  INVITE_COMPLETE: [409, "This wallet is already confirmed."],
  INVITE_EXPIRED: [409, "This invite expired. Ask the sponsor for a new code."],
  INVALID_PROOF: [400, "The wallet signature was not accepted. Request a new challenge and sign again."],
  ALREADY_MEMBER: [409, "Your account is already part of this program."],
  WALLET_IN_USE: [409, "Another member of this program already uses this wallet."],
} as const;

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!requireSameOrigin(request)) return badOrigin();
  const { id } = await context.params;
  const user = await requestAppUser(request);
  if (!user) return unauthenticated();
  if (!isUuid(id)) return notFound();
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return invalidBody();
  const { public_wallet: wallet, signature } = parsed.data;

  try {
    const result = await withTransaction(async (tx) => {
      const [invite] = (await tx`
        select id, program_id, role, expires_at, redeemed_by, proved_at, member_id
        from program_invite where id = ${id} and redeemed_by = ${user.id} for update
      `) as unknown as (InviteState & { program_id: string; role: string })[];
      if (!invite) return "NOT_FOUND" as const;
      if (invite.member_id || invite.proved_at) return "INVITE_COMPLETE" as const;
      if (inviteExpired(invite)) return "INVITE_EXPIRED" as const;
      // Returned, not thrown: a failed signature must still burn the challenge.
      if (!(await consumeWalletChallenge(tx, { userId: user.id, inviteId: id, wallet, signature }))) {
        return "INVALID_PROOF" as const;
      }
      const taken = await tx`select user_id from program_member
        where program_id = ${invite.program_id} and (user_id = ${user.id} or public_wallet = ${wallet})`;
      if (taken.length) {
        return taken.some((row) => row.user_id === user.id) ? "ALREADY_MEMBER" as const : "WALLET_IN_USE" as const;
      }
      if (invite.role === "VERIFIER") {
        await tx`update program_invite set public_wallet = ${wallet}, proved_at = now() where id = ${id}`;
        return "awaiting_staff" as const;
      }
      const [member] = await tx`insert into program_member (program_id, user_id, role, public_wallet)
        values (${invite.program_id}, ${user.id}, 'RECIPIENT', ${wallet}) returning id`;
      await tx`update program_invite set public_wallet = ${wallet}, proved_at = now(), member_id = ${member.id} where id = ${id}`;
      return "active" as const;
    });
    if (result === "active" || result === "awaiting_staff") return jsonOk({ status: result });
    if (result === "NOT_FOUND") return notFound();
    return jsonError(result, FAILURES[result][0], FAILURES[result][1]);
  } catch (error) {
    if ((error as { code?: string }).code === "23505") return jsonError("WALLET_IN_USE", 409, FAILURES.WALLET_IN_USE[1]);
    console.error("wallet proof failed");
    return jsonError("SERVER_ERROR", 500, "Something went wrong. Try again.");
  }
}
