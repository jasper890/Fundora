import { z } from "zod";
import { accountIpDigest } from "@/lib/auth/throttle";
import { sql } from "@/lib/db";
import { clientIp, jsonError, jsonOk, requireSameOrigin } from "@/lib/http";
import { badOrigin, hashCode, invalidBody, isNativeRequest, rateLimited, reserveAttempt } from "@/lib/mobile";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { createSupabaseTokenClient } from "@/lib/supabase/server";

const Body = z.strictObject({
  username: z.string().trim().toLowerCase().min(1).max(150),
  code: z.string().min(1).max(64),
  new_password: z.string().min(8).max(128),
});

/** Public: set a new password with a staff-issued one-time code. Unknown user and wrong code look the same. */
export async function POST(request: Request) {
  if (!isNativeRequest(request) && !requireSameOrigin(request)) return badOrigin();
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return invalidBody();
  const { username, code, new_password: password } = parsed.data;
  const refund = await reserveAttempt(`recover:${username}`, request);
  if (!refund) return rateLimited();

  const db = sql();
  // One statement claims the code, so two requests cannot both use it.
  const [claimed] = await db`
    update password_reset_code c set used_at = now() from app_user u
    where u.id = c.user_id and lower(u.username) = ${username} and u.is_active = true
      and c.code_hash = ${hashCode(code)} and c.used_at is null and c.expires_at > now()
    returning c.id, c.user_id, u.username`;
  if (!claimed) return jsonError("INVALID_RECOVERY", 400, "The username or code is not valid, or the code has expired.");

  const { error } = await createSupabaseAdmin().auth.admin.updateUserById(String(claimed.user_id), { password });
  if (error) {
    await db`update password_reset_code set used_at = null where id = ${claimed.id}`;
    return jsonError("PASSWORD_REJECTED", 400, "The new password was rejected. Your code still works.");
  }
  await db`update app_user set must_change_password = false where id = ${claimed.user_id}`;
  await refund();
  // Lift a login lockout caused by the forgotten password.
  await db`delete from login_attempt
    where account_ip_digest = ${accountIpDigest(username, clientIp(request), process.env.AUTH_THROTTLE_SECRET!)}`;
  // Best effort: end every existing session of a recovered account.
  try {
    const client = createSupabaseTokenClient();
    await client.auth.signInWithPassword({ email: `${claimed.username}@users.proofpay.local`, password });
    await client.auth.signOut({ scope: "global" });
  } catch {
    console.error("session revocation after recovery failed");
  }
  return jsonOk({ recovered: true });
}
