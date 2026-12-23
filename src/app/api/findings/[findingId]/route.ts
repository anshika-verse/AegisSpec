import { NextRequest } from "next/server";
import { z } from "zod";
import { apiError, apiSuccess } from "@/lib/api/response";
import { requireAuthenticatedUser } from "@/lib/supabase/server";
import {
  getFindingDetailForUser,
  listAuditEventsForUser,
} from "@/lib/db/findings";
import { buildRemediationProposal } from "@/lib/analysis/remediation-proposal";

const paramsSchema = z.object({
  findingId: z.string().uuid(),
});

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ findingId: string }> },
) {
  const auth = await requireAuthenticatedUser();
  if (!auth) {
    return apiError("UNAUTHORIZED", "Authentication required.", 401);
  }

  const parsed = paramsSchema.safeParse(await context.params);
  if (!parsed.success) {
    return apiError("VALIDATION_ERROR", "Invalid finding identifier.", 400);
  }

  try {
    const finding = await getFindingDetailForUser(
      auth.supabase,
      auth.user.id,
      parsed.data.findingId,
    );

    if (!finding) {
      return apiError("NOT_FOUND", "Finding not found.", 404);
    }

    const auditHistory = await listAuditEventsForUser(
      auth.supabase,
      auth.user.id,
      {
        findingId: finding.id,
        limit: 25,
      },
    );

    const remediationProposal = buildRemediationProposal({
      category: finding.category,
      filePath: finding.filePath,
      startLine: finding.startLine,
      endLine: finding.endLine,
      evidenceRedacted: finding.evidenceRedacted,
    });

    return apiSuccess({ finding, remediationProposal, auditHistory });
  } catch {
    return apiError("INTERNAL_ERROR", "Failed to load finding details.", 500);
  }
}
