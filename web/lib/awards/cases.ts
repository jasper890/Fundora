import "server-only";
import { sql } from "@/lib/db";

export type SupportCase = {
  id: string;
  kind: "DISPUTE" | "REFUND_ESCALATION" | "SUPPORT";
  status: "OPEN" | "IN_REVIEW" | "RESOLVED";
  award_id: string;
  award_title: string;
  note: string;
  outcome: string | null;
  outcome_note: string | null;
  opened_by: string;
  created_at: Date | string;
  updated_at: Date | string;
};

/** Case rows without any evidence. `openerId` null means every case; the caller must have checked staff. */
export async function loadCases(filter: { openerId: string | null; id?: string; unresolvedOnly?: boolean }) {
  const id = filter.id ?? null;
  return (await sql()`
    select c.id, c.kind, c.status, c.award_id, p.title as award_title, c.note, c.outcome, c.outcome_note,
      u.username as opened_by, c.created_at, c.updated_at
    from support_case c
    join award a on a.id = c.award_id
    join program p on p.id = a.program_id
    join app_user u on u.id = c.opened_by
    where (${filter.openerId}::uuid is null or c.opened_by = ${filter.openerId}::uuid)
      and (${id}::uuid is null or c.id = ${id}::uuid)
      and (${filter.unresolvedOnly ?? false}::boolean = false or c.status <> 'RESOLVED')
    order by c.created_at desc
    limit 100
  `) as unknown as SupportCase[];
}
