import { listVisibleAwardsForUser, myRoles } from "@/lib/awards/queries";
import { sql } from "@/lib/db";
import { jsonOk } from "@/lib/http";
import { isUuid, notFound, requestAppUser, unauthenticated } from "@/lib/mobile";
import type { Role } from "@/lib/types";

// Whose wallet each money-moving action touches, and which way.
const MONEY: Record<string, { role: Role; direction: "in" | "out" }> = {
  FUND: { role: "SPONSOR", direction: "out" },
  REFUND: { role: "SPONSOR", direction: "in" },
  PAY: { role: "RECIPIENT", direction: "in" },
};

type Row = {
  id: string; kind: "chain" | "review"; action: string; status: string; award_id: string; award_title: string;
  at: Date | string; tx_hash: string | null; ledger: string | null; base_units: string;
};

/** Chain operations and review notes on the caller's visible awards, newest first. */
export async function GET(request: Request) {
  const user = await requestAppUser(request);
  if (!user) return unauthenticated();
  const awardId = new URL(request.url).searchParams.get("award_id");
  if (awardId !== null && !isUuid(awardId)) return notFound();
  let awards = await listVisibleAwardsForUser(user);
  if (awardId) {
    awards = awards.filter((award) => award.id === awardId);
    if (!awards.length) return notFound();
  }
  if (!awards.length) return jsonOk({ items: [] });

  const db = sql();
  const ids = awards.map((award) => award.id);
  const rows = (await db`
    select * from (
      select co.id, 'chain' as kind, co.action, co.status, co.award_id, p.title as award_title,
        co.created_at as at, co.signed_hash as tx_hash, co.confirmed_ledger::text as ledger,
        a.base_units::text as base_units
      from chain_operation co
      join award a on a.id = co.award_id
      join program p on p.id = a.program_id
      where co.award_id in ${db(ids)}
        and co.status in ('SIGNED', 'SUBMITTED', 'UNKNOWN', 'CONFIRMED_SUCCESS', 'CONFIRMED_FAILED')
      union all
      select ra.id, 'review', ra.action, ra.status, ra.award_id, p.title,
        ra.created_at, null, null, a.base_units::text
      from review_action ra
      join award a on a.id = ra.award_id
      join program p on p.id = a.program_id
      where ra.award_id in ${db(ids)}
    ) items
    order by at desc, id
    limit 50
  `) as unknown as Row[];

  const roles = new Map(awards.map((award) => [award.id, myRoles(award, user.id)]));
  return jsonOk({
    items: rows.map((row) => {
      const money = row.kind === "chain" ? MONEY[row.action] : undefined;
      const mine = money && row.status !== "CONFIRMED_FAILED" && roles.get(row.award_id)?.includes(money.role);
      return {
        id: row.id,
        kind: row.kind,
        action: row.action,
        status: row.status,
        award_id: row.award_id,
        award_title: row.award_title,
        at: new Date(row.at).toISOString(),
        tx_hash: row.tx_hash || null,
        ledger: row.ledger,
        amount_base_units: money ? row.base_units : null,
        direction: mine ? money.direction : "none",
      };
    }),
  });
}
