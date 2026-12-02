import { z } from "zod";
import { loadAppUserByAuthId } from "@/lib/awards/queries";
import { sql, withTransaction } from "@/lib/db";
import { jsonError, jsonOk, requireSameOrigin } from "@/lib/http";
import {
  badOrigin, hashCode, invalidBody, inviteExpired, isNativeRequest, rateLimited, reserveAttempt,
  unauthenticated, Username, type InviteState,
} from "@/lib/mobile";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { createSupabaseTokenClient, getRequestAuthUser } from "@/lib/supabase/server";

const Body = z.strictObject({
  code: z.string().min(1).max(64),
  username: Username.optional(),
  password: z.string().min(8).max(128).optional(),
});

type Invite = InviteState & { id: string; program_id: string };
const invalidCode = () => jsonError("INVALID_CODE", 404, "That code is not valid or has expired.");

/** Locks the invite and binds it to one account. Repeating it for the same account is harmless. */
async function claim(tx: ReturnType<typeof sql>, codeHash: string, userId: string) {
  const [invite] = (await tx`
    select id, program_id, expires_at, redeemed_by, proved_at, member_id
    from program_invite where code_hash = ${codeHash} for update
  `) as unknown as Invite[];
  if (!invite || inviteExpired(invite) || (invite.redeemed_by && invite.redeemed_by !== userId)) return "invalid" as const;
  if (invite.redeemed_by === userId) return { id: invite.id };
  const member = await tx`select 1 from program_member where program_id = ${invite.program_id} and user_id = ${userId} limit 1`;
  if (member.length) return "member" as const;
  await tx`update program_invite set redeemed_by = ${userId}, redeemed_at = now() where id = ${invite.id}`;
  return { id: invite.id };
}

export async function POST(request: Request) {
  const native = isNativeRequest(request);
  if (!native && !requireSameOrigin(request)) return badOrigin();
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return jsonError("INVALID_BODY", 400, "Use a username of 3 to 64 letters or numbers and a password of at least 8 characters.");
  }
  const { code, username, password } = parsed.data;

  const authUser = await getRequestAuthUser(request);
  const me = authUser ? await loadAppUserByAuthId(authUser.id) : null;
  // A stale token must refresh, never fall through to creating a second account.
  if (!me && (authUser || request.headers.has("authorization"))) return unauthenticated();
  if (!me) {
    if (!username || !password) return invalidBody();
    // Tokens are only ever handed to the native app.
    if (!native) return badOrigin();
  }

  const refund = await reserveAttempt("code:invite", request);
  if (!refund) return rateLimited();
  const codeHash = hashCode(code);

  if (me) {
    const result = await withTransaction((tx) => claim(tx, codeHash, me.id));
    if (result === "invalid") return invalidCode();
    if (result === "member") return jsonError("ALREADY_MEMBER", 409, "Your account is already part of this program.");
    await refund();
    return jsonOk({ invite_id: result.id });
  }

  // Check the code before creating anything.
  const [open] = await sql()`select id from program_invite
    where code_hash = ${codeHash} and redeemed_by is null and expires_at > now()`;
  if (!open) return invalidCode();

  const admin = createSupabaseAdmin();
  const email = `${username}@users.proofpay.local`;
  const created = await admin.auth.admin.createUser({
    email, password, email_confirm: true, user_metadata: { username },
  });
  if (created.error || !created.data.user) {
    return jsonError("USERNAME_UNAVAILABLE", 409, "That username or password was not accepted. Choose another.");
  }
  const userId = created.data.user.id;
  let inviteId: string;
  try {
    inviteId = await withTransaction(async (tx) => {
      await tx`insert into app_user (id, username, is_staff, is_active, must_change_password)
        values (${userId}, ${username!}, false, true, false)`;
      const result = await claim(tx, codeHash, userId);
      // Throwing rolls the profile back with the failed claim.
      if (typeof result === "string") throw new Error(result);
      return result.id;
    });
  } catch (error) {
    await admin.auth.admin.deleteUser(userId).catch(() => undefined);
    if ((error as Error).message === "invalid") return invalidCode();
    if ((error as { code?: string }).code === "23505") {
      return jsonError("USERNAME_UNAVAILABLE", 409, "That username or password was not accepted. Choose another.");
    }
    console.error("invite redemption failed");
    return jsonError("SERVER_ERROR", 500, "Something went wrong. Try again.");
  }

  const { data, error } = await createSupabaseTokenClient().auth.signInWithPassword({ email, password: password! });
  if (error || !data.session) {
    return jsonError("SIGN_IN_REQUIRED", 503, "Your account was created. Sign in with your new password.");
  }
  await refund();
  return jsonOk({
    invite_id: inviteId,
    username,
    access_token: data.session.access_token,
    refresh_token: data.session.refresh_token,
    expires_at: data.session.expires_at,
  }, 201);
}
