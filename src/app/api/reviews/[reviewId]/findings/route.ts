import { NextRequest } from "next/server";
import { z } from "zod";
import { apiError, apiSuccess } from "@/lib/api/response";
import { requireAuthenticatedUser } from "@/lib/supabase/server";
import { getReviewByIdForUser, type AppSupabaseClient } from "@/lib/db/queries";

const paramsSchema = z.object({
  reviewId: z.string().uuid(),
});

const querySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).optional().default(50),
  offset: z.coerce.number().int().min(0).optional().default(0),
});

export interface FindingWithCitationsItem {
  id: string;
  reviewId: string;
  fingerprint: string;
  title: string;
  description: string;
  severity: string;
  confidence: number;
  category: string | null;
  filePath: string | null;
  startLine: number | null;
  endLine: number | null;
  evidenceRedacted: string | null;
  reasoningSummary: string | null;
  remediation: string | null;
  verificationStatus: string;
  disposition: string;
  updatedAt: string;
  citations: Array<{
    id: string;
    policyChunkId: string;
    controlId: string | null;
    sectionRef: string | null;
    sourceTitle: string | null;
    sourceUrl: string | null;
    versionLabel: string | null;
    quotedExcerpt: string | null;
    relevanceNote: string | null;
  }>;
}

export async function listFindingsForReview(
  supabase: AppSupabaseClient,
  reviewId: string,
  limit = 50,
  offset = 0,
): Promise<FindingWithCitationsItem[]> {
  const { data: rows, error } = await supabase
    .from("findings")
    .select(
      "id, review_id, fingerprint, title, description, severity, confidence, category, file_path, start_line, end_line, evidence_redacted, reasoning_summary, remediation, verification_status, disposition, updated_at",
    )
    .eq("review_id", reviewId)
    .order("created_at", { ascending: true })
    .range(offset, offset + limit - 1);

  if (error) {
    throw new Error("Failed to load findings.");
  }

  const findingList = rows ?? [];
  if (findingList.length === 0) {
    return [];
  }

  const findingIds = findingList.map((f) => f.id);
  const { data: citationRows, error: citErr } = await supabase
    .from("finding_citations")
    .select("id, finding_id, policy_chunk_id, quoted_excerpt, relevance_note")
    .in("finding_id", findingIds);

  if (citErr) {
    throw new Error("Failed to load finding citations.");
  }

  const chunkIds = Array.from(
    new Set((citationRows ?? []).map((c) => c.policy_chunk_id)),
  );
  const chunkMap = new Map<
    string,
    {
      control_id: string;
      section_ref: string;
      source_id: string;
    }
  >();
  const sourceMap = new Map<
    string,
    { title: string; source_url: string | null; version_label: string | null }
  >();

  if (chunkIds.length > 0) {
    const { data: chunks } = await supabase
      .from("policy_chunks")
      .select("id, control_id, section_ref, source_id")
      .in("id", chunkIds);

    const sourceIds = new Set<string>();
    for (const c of chunks ?? []) {
      chunkMap.set(c.id, c);
      sourceIds.add(c.source_id);
    }

    if (sourceIds.size > 0) {
      const { data: sources } = await supabase
        .from("policy_sources")
        .select("id, title, source_url, version_label")
        .in("id", Array.from(sourceIds));

      for (const s of sources ?? []) {
        sourceMap.set(s.id, s);
      }
    }
  }

  const citationsByFinding = new Map<
    string,
    FindingWithCitationsItem["citations"]
  >();

  for (const cit of citationRows ?? []) {
    const chunk = chunkMap.get(cit.policy_chunk_id);
    const source = chunk ? sourceMap.get(chunk.source_id) : undefined;
    const list = citationsByFinding.get(cit.finding_id) ?? [];
    list.push({
      id: cit.id,
      policyChunkId: cit.policy_chunk_id,
      controlId: chunk?.control_id ?? null,
      sectionRef: chunk?.section_ref ?? null,
      sourceTitle: source?.title ?? null,
      sourceUrl: source?.source_url ?? null,
      versionLabel: source?.version_label ?? null,
      quotedExcerpt: cit.quoted_excerpt,
      relevanceNote: cit.relevance_note,
    });
    citationsByFinding.set(cit.finding_id, list);
  }

  return findingList.map((row) => ({
    id: row.id,
    reviewId: row.review_id,
    fingerprint: row.fingerprint,
    title: row.title,
    description: row.description,
    severity: row.severity,
    confidence: row.confidence,
    category: row.category,
    filePath: row.file_path,
    startLine: row.start_line,
    endLine: row.end_line,
    evidenceRedacted: row.evidence_redacted,
    reasoningSummary: row.reasoning_summary,
    remediation: row.remediation,
    verificationStatus: row.verification_status,
    disposition: row.disposition,
    updatedAt: row.updated_at,
    citations: citationsByFinding.get(row.id) ?? [],
  }));
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ reviewId: string }> },
) {
  const auth = await requireAuthenticatedUser();
  if (!auth) {
    return apiError("UNAUTHORIZED", "Authentication required.", 401);
  }

  const parsedParams = paramsSchema.safeParse(await context.params);
  if (!parsedParams.success) {
    return apiError("VALIDATION_ERROR", "Invalid review identifier.", 400);
  }

  const parsedQuery = querySchema.safeParse({
    limit: request.nextUrl.searchParams.get("limit") ?? undefined,
    offset: request.nextUrl.searchParams.get("offset") ?? undefined,
  });
  if (!parsedQuery.success) {
    return apiError("VALIDATION_ERROR", "Invalid pagination parameters.", 400);
  }

  try {
    const review = await getReviewByIdForUser(
      auth.supabase,
      auth.user.id,
      parsedParams.data.reviewId,
    );
    if (!review) {
      return apiError("NOT_FOUND", "Pull request review not found.", 404);
    }

    const findings = await listFindingsForReview(
      auth.supabase,
      review.id,
      parsedQuery.data.limit,
      parsedQuery.data.offset,
    );

    return apiSuccess({
      reviewId: review.id,
      findings,
    });
  } catch {
    return apiError("INTERNAL_ERROR", "Failed to load review findings.", 500);
  }
}
