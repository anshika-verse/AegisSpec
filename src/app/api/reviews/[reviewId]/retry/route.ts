import { NextRequest } from "next/server";
import { z } from "zod";
import { apiError, apiSuccess } from "@/lib/api/response";
import { requireAuthenticatedUser } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { getReviewByIdForUser } from "@/lib/db/queries";
import { enqueueAnalysisJob } from "@/lib/queue/jobs";
import { recordAuditEvent } from "@/lib/db/audit";

const paramsSchema = z.object({
  reviewId: z.string().uuid(),
});

const RETRY_COOLDOWN_MS = 30_000;

export async function POST(
  _request: NextRequest,
  context: { params: Promise<{ reviewId: string }> },
) {
  const auth = await requireAuthenticatedUser();
  if (!auth) {
    return apiError("UNAUTHORIZED", "Authentication required.", 401);
  }

  const parsed = paramsSchema.safeParse(await context.params);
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

    if (review.status !== "failed" && review.status !== "cancelled") {
      return apiError(
        "CONFLICT",
        "Only failed or cancelled reviews can be retried.",
        409,
      );
    }

    const updatedMs = Date.parse(review.updatedAt);
    if (!Number.isNaN(updatedMs) && Date.now() - updatedMs < RETRY_COOLDOWN_MS) {
      return apiError(
        "RATE_LIMITED",
        "Please wait before retrying this review again.",
        429,
      );
    }

    const admin = createSupabaseAdminClient();
    const { jobId, created } = await enqueueAnalysisJob(admin, review.id);

    if (!created) {
      return apiError(
        "CONFLICT",
        "An active analysis job is already queued or running for this review.",
        409,
      );
    }

    await admin
      .from("pull_request_reviews")
      .update({
        status: "queued",
        error_code: null,
        error_message_safe: null,
      })
      .eq("id", review.id);

    await recordAuditEvent({
      repositoryId: review.repositoryId,
      reviewId: review.id,
      actorType: "user",
      actorId: auth.user.id,
      eventType: "review.retried",
      detailsRedacted: { jobId },
    });

    return apiSuccess({ queued: true, reviewId: review.id, jobId }, 202);
  } catch {
    return apiError("INTERNAL_ERROR", "Failed to enqueue review retry.", 500);
  }
}
