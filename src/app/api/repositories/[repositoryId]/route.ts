import { NextRequest } from "next/server";
import { z } from "zod";
import { apiError, apiSuccess } from "@/lib/api/response";
import { checkMutationRateLimit } from "@/lib/api/rate-limit";
import { requireAuthenticatedUser } from "@/lib/supabase/server";
import { disconnectRepositoryForUser } from "@/lib/db/installations";
import { recordAuditEvent } from "@/lib/db/audit";

const paramsSchema = z.object({
  repositoryId: z.string().uuid(),
});

export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ repositoryId: string }> },
) {
  const auth = await requireAuthenticatedUser();
  if (!auth) {
    return apiError("UNAUTHORIZED", "Authentication required.", 401);
  }

  const rateLimit = checkMutationRateLimit(
    `repo-disconnect:${auth.user.id}`,
    15,
    60_000,
  );
  if (!rateLimit.allowed) {
    return apiError(
      "RATE_LIMITED",
      "Too many disconnect requests. Please wait briefly.",
      429,
    );
  }

  const parsed = paramsSchema.safeParse(await context.params);
  if (!parsed.success) {
    return apiError("VALIDATION_ERROR", "Invalid repository identifier.", 400);
  }

  try {
    const removed = await disconnectRepositoryForUser(
      auth.supabase,
      auth.user.id,
      parsed.data.repositoryId,
    );

    if (!removed) {
      return apiError("NOT_FOUND", "Repository not found.", 404);
    }

    await recordAuditEvent({
      installationId: removed.installationId,
      repositoryId: removed.id,
      actorType: "user",
      actorId: auth.user.id,
      eventType: "repository.disconnected",
      detailsRedacted: {
        fullName: removed.fullName,
      },
    });

    return apiSuccess({ disconnected: true, repositoryId: removed.id });
  } catch {
    return apiError(
      "INTERNAL_ERROR",
      "Failed to disconnect repository.",
      500,
    );
  }
}
