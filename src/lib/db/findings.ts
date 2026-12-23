import { z } from "zod";
import type { AppSupabaseClient } from "@/lib/db/queries";
import type { Json } from "@/lib/supabase/database.types";
import type {
  Disposition,
  Severity,
  VerificationStatus,
} from "@/lib/types/domain";

const uuidSchema = z.string().uuid();

export const humanDispositionInputSchema = z.enum([
  "valid",
  "false_positive",
  "accepted_risk",
  "resolved",
]);
export type HumanDispositionInput = z.infer<typeof humanDispositionInputSchema>;

export interface FindingCitationDetail {
  id: string;
  policyChunkId: string;
  controlId: string | null;
  sectionRef: string | null;
  sourceTitle: string | null;
  sourceType: string | null;
  publisher: string | null;
  sourceUrl: string | null;
  versionLabel: string | null;
  quotedExcerpt: string | null;
  relevanceNote: string | null;
}

export interface FindingDetailRecord {
  id: string;
  reviewId: string;
  repositoryId: string;
  installationId: string;
  repositoryFullName: string;
  githubPrNumber: number;
  headSha: string;
  fingerprint: string;
  title: string;
  description: string;
  severity: Severity;
  confidence: number;
  category: string | null;
  filePath: string | null;
  startLine: number | null;
  endLine: number | null;
  evidenceRedacted: string | null;
  reasoningSummary: string | null;
  remediation: string | null;
  verificationStatus: VerificationStatus;
  disposition: Disposition;
  createdAt: string;
  updatedAt: string;
  citations: FindingCitationDetail[];
}

export interface AuditEventView {
  id: string;
  installationId: string | null;
  repositoryId: string | null;
  reviewId: string | null;
  findingId: string | null;
  actorType: "user" | "system" | "github";
  actorId: string | null;
  eventType: string;
  detailsRedacted: Json;
  createdAt: string;
}

/**
 * Fetch a finding and verify ownership through review -> repository -> installation.
 */
export async function getFindingDetailForUser(
  supabase: AppSupabaseClient,
  userId: string,
  findingId: string,
): Promise<FindingDetailRecord | null> {
  if (!uuidSchema.safeParse(findingId).success) {
    return null;
  }

  const { data: finding, error: findingErr } = await supabase
    .from("findings")
    .select(
      "id, review_id, fingerprint, title, description, severity, confidence, category, file_path, start_line, end_line, evidence_redacted, reasoning_summary, remediation, verification_status, disposition, created_at, updated_at",
    )
    .eq("id", findingId)
    .maybeSingle();

  if (findingErr) {
    throw new Error("Failed to load finding.");
  }
  if (!finding) {
    return null;
  }

  const { data: review, error: revErr } = await supabase
    .from("pull_request_reviews")
    .select("id, repository_id, github_pr_number, head_sha")
    .eq("id", finding.review_id)
    .maybeSingle();

  if (revErr || !review) {
    return null;
  }

  const { data: repo, error: repoErr } = await supabase
    .from("repositories")
    .select("id, installation_id, full_name")
    .eq("id", review.repository_id)
    .maybeSingle();

  if (repoErr || !repo) {
    return null;
  }

  const { data: inst, error: instErr } = await supabase
    .from("github_installations")
    .select("id, owner_user_id")
    .eq("id", repo.installation_id)
    .eq("owner_user_id", userId)
    .maybeSingle();

  if (instErr || !inst) {
    return null;
  }

  const { data: citationRows } = await supabase
    .from("finding_citations")
    .select("id, policy_chunk_id, quoted_excerpt, relevance_note")
    .eq("finding_id", finding.id);

  const chunkIds = Array.from(
    new Set((citationRows ?? []).map((c) => c.policy_chunk_id)),
  );
  const chunkMap = new Map<
    string,
    { control_id: string; section_ref: string; source_id: string }
  >();
  const sourceMap = new Map<
    string,
    {
      title: string;
      source_type: string;
      publisher: string | null;
      source_url: string | null;
      version_label: string | null;
    }
  >();

  if (chunkIds.length > 0) {
    const { data: chunks } = await supabase
      .from("policy_chunks")
      .select("id, control_id, section_ref, source_id")
      .in("id", chunkIds);

    const sourceIds = new Set<string>();
    for (const chunk of chunks ?? []) {
      chunkMap.set(chunk.id, chunk);
      sourceIds.add(chunk.source_id);
    }

    if (sourceIds.size > 0) {
      const { data: sources } = await supabase
        .from("policy_sources")
        .select("id, title, source_type, publisher, source_url, version_label")
        .in("id", Array.from(sourceIds));
      for (const src of sources ?? []) {
        sourceMap.set(src.id, src);
      }
    }
  }

  const citations: FindingCitationDetail[] = (citationRows ?? []).map((c) => {
    const chunk = chunkMap.get(c.policy_chunk_id);
    const src = chunk ? sourceMap.get(chunk.source_id) : undefined;
    return {
      id: c.id,
      policyChunkId: c.policy_chunk_id,
      controlId: chunk?.control_id ?? null,
      sectionRef: chunk?.section_ref ?? null,
      sourceTitle: src?.title ?? null,
      sourceType: src?.source_type ?? null,
      publisher: src?.publisher ?? null,
      sourceUrl: src?.source_url ?? null,
      versionLabel: src?.version_label ?? null,
      quotedExcerpt: c.quoted_excerpt,
      relevanceNote: c.relevance_note,
    };
  });

  return {
    id: finding.id,
    reviewId: finding.review_id,
    repositoryId: repo.id,
    installationId: inst.id,
    repositoryFullName: repo.full_name,
    githubPrNumber: review.github_pr_number,
    headSha: review.head_sha,
    fingerprint: finding.fingerprint,
    title: finding.title,
    description: finding.description,
    severity: finding.severity,
    confidence: finding.confidence,
    category: finding.category,
    filePath: finding.file_path,
    startLine: finding.start_line,
    endLine: finding.end_line,
    evidenceRedacted: finding.evidence_redacted,
    reasoningSummary: finding.reasoning_summary,
    remediation: finding.remediation,
    verificationStatus: finding.verification_status,
    disposition: finding.disposition,
    createdAt: finding.created_at,
    updatedAt: finding.updated_at,
    citations,
  };
}

/**
 * List redacted audit events strictly scoped to installations owned by userId.
 */
export async function listAuditEventsForUser(
  supabase: AppSupabaseClient,
  userId: string,
  filters?: {
    repositoryId?: string;
    reviewId?: string;
    findingId?: string;
    eventType?: string;
    limit?: number;
    offset?: number;
  },
): Promise<AuditEventView[]> {
  const { data: installations, error: instErr } = await supabase
    .from("github_installations")
    .select("id")
    .eq("owner_user_id", userId);

  if (instErr) {
    throw new Error("Failed to load installations for audit history.");
  }

  const installationIds = (installations ?? []).map((i) => i.id);
  if (installationIds.length === 0) {
    return [];
  }

  const limit = Math.min(Math.max(filters?.limit ?? 50, 1), 100);
  const offset = Math.max(filters?.offset ?? 0, 0);

  let query = supabase
    .from("audit_events")
    .select(
      "id, installation_id, repository_id, review_id, finding_id, actor_type, actor_id, event_type, details_redacted, created_at",
    )
    .in("installation_id", installationIds)
    .order("created_at", { ascending: false })
    .range(offset, offset + limit - 1);

  if (filters?.repositoryId) {
    query = query.eq("repository_id", filters.repositoryId);
  }
  if (filters?.reviewId) {
    query = query.eq("review_id", filters.reviewId);
  }
  if (filters?.findingId) {
    query = query.eq("finding_id", filters.findingId);
  }
  if (filters?.eventType) {
    query = query.eq("event_type", filters.eventType);
  }

  const { data, error } = await query;
  if (error) {
    throw new Error("Failed to load audit events.");
  }

  return (data ?? []).map((row) => ({
    id: row.id,
    installationId: row.installation_id,
    repositoryId: row.repository_id,
    reviewId: row.review_id,
    findingId: row.finding_id,
    actorType: row.actor_type,
    actorId: row.actor_id,
    eventType: row.event_type,
    detailsRedacted: row.details_redacted,
    createdAt: row.created_at,
  }));
}
