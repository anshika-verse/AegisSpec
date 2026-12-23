import { NextRequest } from "next/server";
import { z } from "zod";
import { apiError, apiSuccess } from "@/lib/api/response";
import { checkMutationRateLimit } from "@/lib/api/rate-limit";
import { requireAuthenticatedUser } from "@/lib/supabase/server";
import {
  getFindingDetailForUser,
  humanDispositionInputSchema,
} from "@/lib/db/findings";
import { recordAuditEvent } from "@/lib/db/audit";
import { redactSecrets } from "@/lib/analysis/secret-scanner";

const paramsSchema = z.object({
  findingId: z.string().uuid(),
});

const dispositionBodySchema = z.object({
  disposition: humanDispositionInputSchema,
  rationale: z.string().trim().max(1000).optional(),
});

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ findingId: string }> },
) {
  const auth = await requireAuthenticatedUser();
  if (!auth) {
    return apiError("UNAUTHORIZED", "Authentication required.", 401);
  }

  const parsedParams = paramsSchema.safeParse(await context.params);
  if (!parsedParams.success) {
    return apiError("VALIDATION_ERROR", "Invalid finding identifier.", 400);
  }

  const rateLimit = checkMutationRateLimit(
    `disposition:${auth.user.id}`,
    30,
    60_000,
  );
  if (!rateLimit.allowed) {
    return apiError(
      "RATE_LIMITED",
      "Too many disposition updates. Please wait briefly.",
      429,
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError("VALIDATION_ERROR", "Invalid JSON request body.", 400);
  }

  const parsedBody = dispositionBodySchema.safeParse(body);
  if (!parsedBody.success) {
    return apiError(
      "VALIDATION_ERROR",
      "Invalid disposition payload.",
      400,
      parsedBody.error.issues.map((issue) => ({
        path: issue.path.join("."),
        message: issue.message,
      })),
    );
  }

  try {
    const existing = await getFindingDetailForUser(
      auth.supabase,
      auth.user.id,
      parsedParams.data.findingId,
    );

    if (!existing) {
      return apiError("NOT_FOUND", "Finding not found.", 404);
    }

    const previousDisposition = existing.disposition;
    const nextDisposition = parsedBody.data.disposition;
    const safeRationale = parsedBody.data.rationale
      ? redactSecrets(parsedBody.data.rationale).slice(0, 1000)
      : null;

    const { data: updated, error: updateErr } = await auth.supabase
      .from("findings")
      .update({
        disposition: nextDisposition,
      })
      .eq("id", existing.id)
      .select("id, disposition, updated_at")
      .single();

    if (updateErr || !updated) {
      throw new Error("Failed to update finding disposition.");
    }

    const actorLabel =
      (typeof auth.user.user_metadata?.user_name === "string"
        ? auth.user.user_metadata.user_name
        : null) ?? auth.user.id;

    await recordAuditEvent({
      installationId: existing.installationId,
      repositoryId: existing.repositoryId,
      reviewId: existing.reviewId,
      findingId: existing.id,
      actorType: "user",
      actorId: auth.user.id,
      eventType: "finding.disposition_changed",
      detailsRedacted: {
        actorLabel,
        findingTitle: existing.title,
        previousState: previousDisposition,
        newState: nextDisposition,
        rationale: safeRationale,
      },
    });

    return apiSuccess({
      findingId: updated.id,
      previousDisposition,
      disposition: updated.disposition,
      updatedAt: updated.updated_at,
      rationale: safeRationale,
    });
  } catch {
    return apiError(
      "INTERNAL_ERROR",
      "Failed to update finding disposition.",
      500,
    );
  }
}
