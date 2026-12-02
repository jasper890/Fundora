import { z } from "zod";
import { sql } from "@/lib/db";
import { jsonError, jsonOk, requireSameOrigin } from "@/lib/http";
import { badOrigin, forbidden, issueWalletChallenge, requestAppUser, unauthenticated } from "@/lib/mobile";
import { isValidPublicKey } from "@/lib/wallet/validation";

const Body = z.strictObject({ public_wallet: z.string().refine(isValidPublicKey) });

/** A staff-enabled first sponsor has no invite, so proves the wallet here before creating the first program. */
export async function POST(request: Request) {
  if (!requireSameOrigin(request)) return badOrigin();
  const user = await requestAppUser(request);
  if (!user) return unauthenticated();
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return jsonError("INVALID_WALLET", 400, "Send this phone's Stellar address.");
  const db = sql();
  const allowed = await db`
    select 1 from sponsor_grant where user_id = ${user.id}
    union all
    select 1 from program_member where user_id = ${user.id} and role = 'SPONSOR' and active = true
    limit 1`;
  if (!allowed.length) return forbidden();
  return jsonOk(await issueWalletChallenge(db, {
    userId: user.id, username: user.username, inviteId: null, wallet: parsed.data.public_wallet,
  }));
}
