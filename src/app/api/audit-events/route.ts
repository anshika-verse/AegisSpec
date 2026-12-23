import { NextRequest } from "next/server";
import { z } from "zod";
import { apiError, apiSuccess } from "@/lib/api/response";
import { requireAuthenticatedUser } from "@/lib/supabase/server";
import { listAuditEventsForUser } from "@/lib/db/findings";

const querySchema = z.object({
  repositoryId: z.string().uuid().optional(),
  reviewId: z.string().uuid().optional(),
  findingId: z.string().uuid().optional(),
  eventType: z.string().min(1).max(100).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional().default(50),
  offset: z.coerce.number().int().min(0).optional().default(0),
});

export async function GET(request: NextRequest) {
  const auth = await requireAuthenticatedUser();
  if (!auth) {
    return apiError("UNAUTHORIZED", "Authentication required.", 401);
  }

  const parsed = querySchema.safeParse({
    repositoryId: request.nextUrl.searchParams.get("repositoryId") ?? undefined,
    reviewId: request.nextUrl.searchParams.get("reviewId") ?? undefined,
    findingId: request.nextUrl.searchParams.get("findingId") ?? undefined,
    eventType: request.nextUrl.searchParams.get("eventType") ?? undefined,
    limit: request.nextUrl.searchParams.get("limit") ?? undefined,
    offset: request.nextUrl.searchParams.get("offset") ?? undefined,
  });

  if (!parsed.success) {
    return apiError(
      "VALIDATION_ERROR",
      "Invalid audit-events query parameters.",
      400,
    );
  }

  try {
    const events = await listAuditEventsForUser(
      auth.supabase,
      auth.user.id,
      parsed.data,
    );
    return apiSuccess({ events });
  } catch {
    return apiError("INTERNAL_ERROR", "Failed to load audit events.", 500);
  }
}
