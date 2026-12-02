import { z } from "zod";
import { sql } from "@/lib/db";
import { jsonOk, requireSameOrigin } from "@/lib/http";
import {
  badOrigin, forbidden, hashCode, INVITE_TTL_MS, invalidBody, inviteStatus, isProgramSponsor, isUuid,
  newCode, notFound, requestAppUser, unauthenticated, type InviteState,
} from "@/lib/mobile";

const Body = z.strictObject({ role: z.enum(["RECIPIENT", "VERIFIER"]), label: z.string().trim().min(1).max(80) });
type Context = { params: Promise<{ id: string }> };

export async function GET(request: Request, context: Context) {
  const { id } = await context.params;
  const user = await requestAppUser(request);
  if (!user) return unauthenticated();
  if (!isUuid(id)) return notFound();
  const db = sql();
  if (!(await isProgramSponsor(db, id, user.id))) return forbidden();
  const rows = (await db`
    select id, role, label, expires_at, redeemed_by, proved_at, member_id
    from program_invite where program_id = ${id} order by created_at desc
  `) as unknown as (InviteState & { id: string; role: string; label: string })[];
  return jsonOk({
    invites: rows.map((row) => ({
      id: row.id,
      role: row.role,
      label: row.label,
      status: inviteStatus(row),
      expires_at: new Date(row.expires_at).toISOString(),
    })),
  });
}

export async function POST(request: Request, context: Context) {
  if (!requireSameOrigin(request)) return badOrigin();
  const { id } = await context.params;
  const user = await requestAppUser(request);
  if (!user) return unauthenticated();
  if (!isUuid(id)) return notFound();
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return invalidBody();
  const db = sql();
  if (!(await isProgramSponsor(db, id, user.id))) return forbidden();
  const code = newCode();
  const expires = new Date(Date.now() + INVITE_TTL_MS);
  const [invite] = await db`
    insert into program_invite (program_id, role, label, code_hash, created_by, expires_at)
    values (${id}, ${parsed.data.role}, ${parsed.data.label}, ${hashCode(code)}, ${user.id}, ${expires})
    returning id`;
  return jsonOk({ id: invite.id, code, expires_at: expires.toISOString() }, 201);
}
