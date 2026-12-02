import { bearerToken, jsonOk, requireSameOrigin, jsonError } from "@/lib/http";
import { createSupabaseServerClient, createSupabaseTokenClient } from "@/lib/supabase/server";

export async function POST(request: Request) {
  if (!requireSameOrigin(request)) {
    return jsonError("ORIGIN_MISMATCH", 403, "Origin not allowed.");
  }
  const token = bearerToken(request);
  if (token) {
    // Revoke only this phone's session. An already-dead token is a successful sign-out.
    const { error } = await createSupabaseTokenClient().auth.admin.signOut(token, "local");
    if (error && ![401, 403, 404].includes(error.status ?? 0)) {
      return jsonError("LOGOUT_FAILED", 503, "Could not end the session on the server. Try again.");
    }
  } else {
    const supabase = await createSupabaseServerClient();
    await supabase.auth.signOut();
  }
  return jsonOk({ authenticated: false });
}
