import { loadCases } from "@/lib/awards/cases";
import { jsonOk } from "@/lib/http";
import { isUuid, notFound, requestAppUser, unauthenticated } from "@/lib/mobile";

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await requestAppUser(request);
  if (!user) return unauthenticated();
  const { id } = await context.params;
  if (!isUuid(id)) return notFound();
  const [item] = await loadCases({ openerId: user.is_staff ? null : user.id, id });
  return item ? jsonOk(item) : notFound();
}
