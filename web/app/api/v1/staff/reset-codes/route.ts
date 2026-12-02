import { z } from "zod";
import { withTransaction } from "@/lib/db";
import { jsonOk, requireSameOrigin } from "@/lib/http";
import {
  badOrigin, forbidden, hashCode, invalidBody, newCode, notFound, requestAppUser, RESET_CODE_TTL_MS, unauthenticated,
} from "@/lib/mobile";

const Body = z.strictObject({ username: z.string().trim().toLowerCase().min(1).max(150) });

/** One-time password reset code. Shown once; only its hash is kept, and it replaces any earlier code. */
export async function POST(request: Request) {
  if (!requireSameOrigin(request)) return badOrigin();
  const user = await requestAppUser(request);
  if (!user) return unauthenticated();
  if (!user.is_staff) return forbidden();
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return invalidBody();
  const code = newCode();
  const expires = new Date(Date.now() + RESET_CODE_TTL_MS);
  const found = await withTransaction(async (tx) => {
    const [target] = await tx`select id from app_user
      where lower(username) = ${parsed.data.username} and is_active = true for update`;
    if (!target) return false;
    await tx`update password_reset_code set used_at = now() where user_id = ${target.id} and used_at is null`;
    await tx`insert into password_reset_code (user_id, code_hash, issued_by, expires_at)
      values (${target.id}, ${hashCode(code)}, ${user.id}, ${expires})`;
    return true;
  });
  if (!found) return notFound();
  return jsonOk({ code, expires_at: expires.toISOString() }, 201);
}
