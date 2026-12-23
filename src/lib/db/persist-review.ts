import "server-only";

import type { AppSupabaseClient } from "@/lib/db/queries";
import type { IntakeResult } from "@/lib/analysis/intake";
import type { AnalysisPipelineResult } from "@/lib/analysis/pipeline";
import type { Json } from "@/lib/supabase/database.types";
import type { Severity } from "@/lib/types/domain";

export interface ReviewSummaryPayload {
  [key: string]: Json;
  stage: string;
  filesAnalyzed: number;
  excludedFilesCount: number;
  totalAddedLines: number;
  truncated: boolean;
  findingsCount: number;
  verifiedCount: number;
  uncertainCount: number;
  rejectedCount: number;
  aiAvailable: boolean;
  retrievalStatus: string;
  severityCounts: Record<Severity, number>;
}

export function buildReviewSummaryPayload(
  intake: IntakeResult,
  pipeline: AnalysisPipelineResult,
): ReviewSummaryPayload {
  const severityCounts: Record<Severity, number> = {
    critical: 0,
    high: 0,
    medium: 0,
    low: 0,
    info: 0,
  };

  let verifiedCount = 0;
  let uncertainCount = 0;

  for (const finding of pipeline.findings) {
    severityCounts[finding.severity] += 1;
    if (finding.verificationStatus === "verified") {
      verifiedCount += 1;
    } else {
      uncertainCount += 1;
    }
  }

  return {
    stage: "completed",
    filesAnalyzed: intake.normalizedDiff.files.length,
    excludedFilesCount: intake.normalizedDiff.excludedFiles.length,
    totalAddedLines: intake.normalizedDiff.totalAddedLines,
    truncated: intake.normalizedDiff.truncated,
    findingsCount: pipeline.findings.length,
    verifiedCount,
    uncertainCount,
    rejectedCount: pipeline.rejectedCount,
    aiAvailable: pipeline.aiAvailable,
    retrievalStatus: pipeline.retrievalStatus,
    severityCounts,
  };
}

/**
 * Persist review status, summary, findings, and approved citations in a single
 * Postgres transaction via persist_review_results RPC.
 */
export async function persistReviewAnalysisResult(
  admin: AppSupabaseClient,
  intake: IntakeResult,
  pipeline: AnalysisPipelineResult,
): Promise<{ persistedCount: number; summary: ReviewSummaryPayload }> {
  const summary = buildReviewSummaryPayload(intake, pipeline);

  const findingsPayload = pipeline.findings.map((f) => ({
    fingerprint: f.fingerprint,
    title: f.title,
    description: f.description,
    severity: f.severity,
    confidence: f.confidence,
    category: f.category,
    filePath: f.filePath,
    startLine: f.startLine,
    endLine: f.endLine,
    evidenceRedacted: f.evidenceRedacted,
    reasoningSummary: f.reasoningSummary,
    remediation: f.remediation,
    verificationStatus: f.verificationStatus,
    citation: f.citation,
  }));

  const { data, error } = await admin.rpc("persist_review_results", {
    p_review_id: intake.reviewId,
    p_summary: summary,
    p_policy_pack_version: pipeline.policyPackVersion,
    p_model_provider: pipeline.modelProvider,
    p_model_name: pipeline.modelName,
    p_prompt_version: pipeline.promptVersion,
    p_findings: findingsPayload as unknown as Json,
  });

  if (error) {
    throw new Error("Failed to persist review findings transactionally.");
  }

  return {
    persistedCount: typeof data === "number" ? data : pipeline.findings.length,
    summary,
  };
}
