import { NextRequest } from "next/server";
import { z } from "zod";
import { apiError, apiSuccess } from "@/lib/api/response";
import { requireAuthenticatedUser } from "@/lib/supabase/server";
import { getDashboardDataForUser } from "@/lib/db/queries";
import { reviewStatusSchema } from "@/lib/types/domain";

const listReviewsQuerySchema = z.object({
  repositoryId: z.string().uuid().optional(),
  status: reviewStatusSchema.optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

export async function GET(request: NextRequest) {
  const auth = await requireAuthenticatedUser();
  if (!auth) {
    return apiError("UNAUTHORIZED", "Authentication required.", 401);
  }

  const rawParams = {
    repositoryId: request.nextUrl.searchParams.get("repositoryId") ?? undefined,
    status: request.nextUrl.searchParams.get("status") ?? undefined,
    limit: request.nextUrl.searchParams.get("limit") ?? undefined,
  };

  const parsed = listReviewsQuerySchema.safeParse(rawParams);
  if (!parsed.success) {
    return apiError(
      "VALIDATION_ERROR",
      "Invalid query parameters.",
      400,
      parsed.error.issues.map((issue) => ({
        path: issue.path.join("."),
        message: issue.message,
      })),
    );
  }

  try {
    const data = await getDashboardDataForUser(
      auth.supabase,
      auth.user.id,
      parsed.data,
    );
    return apiSuccess({
      reviews: data.reviews,
      metrics: data.metrics,
    });
  } catch {
    return apiError(
      "INTERNAL_ERROR",
      "Failed to retrieve pull request reviews.",
      500,
    );
  }
}
