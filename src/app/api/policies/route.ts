import { NextRequest } from "next/server";
import { z } from "zod";
import { apiError, apiSuccess } from "@/lib/api/response";
import { requireAuthenticatedUser } from "@/lib/supabase/server";
import { listApprovedPolicies } from "@/lib/policy/retrieval";

const querySchema = z.object({
  category: z
    .enum([
      "secret_hygiene",
      "access_control",
      "sensitive_data",
      "transport_storage",
      "input_error_handling",
    ])
    .optional(),
});

export async function GET(request: NextRequest) {
  const auth = await requireAuthenticatedUser();
  if (!auth) {
    return apiError("UNAUTHORIZED", "Authentication required.", 401);
  }

  const parsed = querySchema.safeParse({
    category: request.nextUrl.searchParams.get("category") ?? undefined,
  });
  if (!parsed.success) {
    return apiError("VALIDATION_ERROR", "Invalid policy category filter.", 400);
  }

  try {
    const result = await listApprovedPolicies(
      auth.supabase,
      parsed.data.category,
    );
    return apiSuccess(result);
  } catch {
    return apiError(
      "INTERNAL_ERROR",
      "Failed to load approved policy controls.",
      500,
    );
  }
}
