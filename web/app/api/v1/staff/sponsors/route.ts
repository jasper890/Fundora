import { z } from "zod";
import { sql } from "@/lib/db";
import { jsonOk, requireSameOrigin } from "@/lib/http";
import { badOrigin, forbidden, invalidBody, notFound, requestAppUser, unauthenticated } from "@/lib/mobile";

const Body = z.strictObject({ username: z.string().trim().toLowerCase().min(1).max(150) });

/** Let an account create its first program. */
export async function POST(request: Request) {
  if (!requireSameOrigin(request)) return badOrigin();
  const user = await requestAppUser(request);
  if (!user) return unauthenticated();
  if (!user.is_staff) return forbidden();
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return invalidBody();
  const db = sql();
  const [target] = await db`select id, username from app_user
    where lower(username) = ${parsed.data.username} and is_active = true`;
  if (!target) return notFound();
  await db`insert into sponsor_grant (user_id, granted_by) values (${target.id}, ${user.id})
    on conflict (user_id) do nothing`;
  return jsonOk({ username: target.username, can_create_program: true });
}
