import { z } from "zod";
import { loadCases } from "@/lib/awards/cases";
import { sql } from "@/lib/db";
import { jsonError, jsonOk, requireSameOrigin } from "@/lib/http";
import { badOrigin, forbidden, invalidBody, isUuid, notFound, requestAppUser, unauthenticated } from "@/lib/mobile";

const Body = z.strictObject({
  status: z.enum(["OPEN", "IN_REVIEW", "RESOLVED"]),
  outcome: z.string().trim().max(500).optional(),
  note: z.string().trim().max(2000).optional(),
}).refine((body) => body.status !== "RESOLVED" || !!body.outcome);

/** Staff record where a case stands. This never moves money or touches the award. */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!requireSameOrigin(request)) return badOrigin();
  const user = await requestAppUser(request);
  if (!user) return unauthenticated();
  if (!user.is_staff) return forbidden();
  const { id } = await context.params;
  if (!isUuid(id)) return notFound();
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return invalidBody();
  const db = sql();
  // A resolved case is the record; it is not rewritten.
  const updated = await db`
    update support_case set status = ${parsed.data.status}, outcome = ${parsed.data.outcome || null},
      outcome_note = ${parsed.data.note || null}, updated_by = ${user.id}, updated_at = now()
    where id = ${id} and status <> 'RESOLVED' returning id`;
  const [item] = await loadCases({ openerId: null, id });
  if (!item) return notFound();
  if (!updated.length) return jsonError("CASE_RESOLVED", 409, "This case is already resolved.");
  return jsonOk(item);
}
