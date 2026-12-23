import { apiError, apiSuccess } from "@/lib/api/response";
import { requireAuthenticatedUser } from "@/lib/supabase/server";
import { listConnectedRepositoriesForUser } from "@/lib/db/installations";

export async function GET() {
  const auth = await requireAuthenticatedUser();
  if (!auth) {
    return apiError("UNAUTHORIZED", "Authentication required.", 401);
  }

  try {
    const data = await listConnectedRepositoriesForUser(
      auth.supabase,
      auth.user.id,
    );
    return apiSuccess(data);
  } catch {
    return apiError(
      "INTERNAL_ERROR",
      "Failed to load connected repositories.",
      500,
    );
  }
}
