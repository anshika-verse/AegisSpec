import { createSupabaseServerClient } from "@/lib/supabase/server";
import { apiError, apiSuccess } from "@/lib/api/response";

export async function POST() {
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return apiSuccess({ signedOut: true });
  }

  const { error } = await supabase.auth.signOut();
  if (error) {
    return apiError("INTERNAL_ERROR", "Unable to sign out.", 500);
  }

  return apiSuccess({ signedOut: true });
}
