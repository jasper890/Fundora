import { loadCases } from "@/lib/awards/cases";
import { sql } from "@/lib/db";
import { jsonOk } from "@/lib/http";
import { forbidden, requestAppUser, unauthenticated } from "@/lib/mobile";

export async function GET(request: Request) {
  const user = await requestAppUser(request);
  if (!user) return unauthenticated();
  if (!user.is_staff) return forbidden();
  const appointments = await sql()`
    select i.id, i.program_id, p.title as program_title, s.username as sponsor_name, u.username, i.label,
      i.public_wallet, i.proved_at, i.expires_at
    from program_invite i
    join program p on p.id = i.program_id
    join app_user s on s.id = i.created_by
    join app_user u on u.id = i.redeemed_by
    where i.role = 'VERIFIER' and i.proved_at is not null and i.member_id is null
    order by i.proved_at
    limit 100`;
  return jsonOk({ appointments, cases: await loadCases({ openerId: null, unresolvedOnly: true }) });
}
