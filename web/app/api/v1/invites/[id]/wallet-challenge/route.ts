import { z } from "zod";
import { sql } from "@/lib/db";
import { jsonError, jsonOk, requireSameOrigin } from "@/lib/http";
import {
  badOrigin, inviteExpired, isUuid, issueWalletChallenge, notFound, requestAppUser, unauthenticated, type InviteState,
} from "@/lib/mobile";
import { isValidPublicKey } from "@/lib/wallet/validation";

const Body = z.strictObject({ public_wallet: z.string().refine(isValidPublicKey) });

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!requireSameOrigin(request)) return badOrigin();
  const { id } = await context.params;
  const user = await requestAppUser(request);
  if (!user) return unauthenticated();
  if (!isUuid(id)) return notFound();
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError("INVALID_WALLET", 400, "Send this phone's Stellar address.");
  const db = sql();
  const [invite] = (await db`
    select id, expires_at, redeemed_by, proved_at, member_id
    from program_invite where id = ${id} and redeemed_by = ${user.id}
  `) as unknown as InviteState[];
  if (!invite) return notFound();
  if (invite.member_id || invite.proved_at) return jsonError("INVITE_COMPLETE", 409, "This wallet is already confirmed.");
  if (inviteExpired(invite)) return jsonError("INVITE_EXPIRED", 409, "This invite expired. Ask the sponsor for a new code.");
  return jsonOk(await issueWalletChallenge(db, {
    userId: user.id, username: user.username, inviteId: id, wallet: parsed.data.public_wallet,
  }));
}
