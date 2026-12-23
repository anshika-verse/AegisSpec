import { NextRequest } from "next/server";
import { z } from "zod";
import { apiError, apiSuccess } from "@/lib/api/response";
import { requireAuthenticatedUser } from "@/lib/supabase/server";
import { getReviewByIdForUser } from "@/lib/db/queries";

const paramsSchema = z.object({
  reviewId: z.string().uuid(),
});

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ reviewId: string }> },
) {
  const auth = await requireAuthenticatedUser();
  if (!auth) {
    return apiError("UNAUTHORIZED", "Authentication required.", 401);
  }

  const resolvedParams = await context.params;
  const parsed = paramsSchema.safeParse(resolvedParams);
  if (!parsed.success) {
    return apiError("VALIDATION_ERROR", "Invalid review identifier.", 400);
  }

  try {
    const review = await getReviewByIdForUser(
      auth.supabase,
      auth.user.id,
      parsed.data.reviewId,
    );
    if (!review) {
      return apiError("NOT_FOUND", "Pull request review not found.", 404);
    }
    return apiSuccess(review);
  } catch {
    return apiError(
      "INTERNAL_ERROR",
      "Failed to retrieve pull request review.",
      500,
    );
  }
}
