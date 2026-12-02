import { z } from "zod";
import { sql } from "@/lib/db";
import { jsonError, jsonOk, requireSameOrigin } from "@/lib/http";
import {
  badOrigin, hashCode, invalidBody, inviteStatus, isNativeRequest, rateLimited, reserveAttempt, type InviteState,
} from "@/lib/mobile";

const Body = z.strictObject({ code: z.string().min(1).max(64) });

/** Public: only someone holding the code learns anything, and every miss looks the same. */
export async function POST(request: Request) {
  if (!isNativeRequest(request) && !requireSameOrigin(request)) return badOrigin();
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return invalidBody();
  const refund = await reserveAttempt("code:invite", request);
  if (!refund) return rateLimited();
  const [row] = (await sql()`
    select i.id, i.role, i.expires_at, i.redeemed_by, i.proved_at, i.member_id,
      p.title as program_title, u.username as sponsor_name
    from program_invite i
    join program p on p.id = i.program_id
    join app_user u on u.id = i.created_by
    where i.code_hash = ${hashCode(parsed.data.code)}
  `) as unknown as (InviteState & { id: string; role: string; program_title: string; sponsor_name: string })[];
  if (!row) return jsonError("INVALID_CODE", 404, "That code is not valid or has expired.");
  await refund();
  return jsonOk({
    invite_id: row.id,
    program_title: row.program_title,
    sponsor_name: row.sponsor_name,
    role: row.role,
    status: inviteStatus(row),
  });
}
