import { z } from "zod";
import { loadCases } from "@/lib/awards/cases";
import { listVisibleAwardsForUser } from "@/lib/awards/queries";
import { sql } from "@/lib/db";
import { jsonOk, requireSameOrigin } from "@/lib/http";
import { badOrigin, invalidBody, notFound, requestAppUser, unauthenticated } from "@/lib/mobile";

const Body = z.strictObject({
  award_id: z.guid(),
  kind: z.enum(["DISPUTE", "REFUND_ESCALATION", "SUPPORT"]),
  note: z.string().trim().min(1).max(2000),
});

export async function GET(request: Request) {
  const user = await requestAppUser(request);
  if (!user) return unauthenticated();
  return jsonOk({ cases: await loadCases({ openerId: user.is_staff ? null : user.id }) });
}

export async function POST(request: Request) {
  if (!requireSameOrigin(request)) return badOrigin();
  const user = await requestAppUser(request);
  if (!user) return unauthenticated();
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return invalidBody();
  const { award_id: awardId, kind, note } = parsed.data;
  if (!(await listVisibleAwardsForUser(user)).some((award) => award.id === awardId)) return notFound();
  const [created] = await sql()`
    insert into support_case (award_id, kind, note, opened_by)
    values (${awardId}, ${kind}, ${note}, ${user.id}) returning id`;
  const [item] = await loadCases({ openerId: user.id, id: String(created.id) });
  return jsonOk(item, 201);
}
