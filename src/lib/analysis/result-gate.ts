import crypto from "node:crypto";
import {
  isLineRangeInChangedDiff,
  type NormalizedDiffFile,
} from "@/lib/analysis/diff-normalizer";
import { redactSecrets } from "@/lib/analysis/secret-scanner";
import type { RetrievedPolicyChunk } from "@/lib/policy/retrieval";
import type { CandidateFindingProposal } from "@/lib/analysis/auditor";
import type { VerifierDecision } from "@/lib/analysis/schemas";
import type { Severity, VerificationStatus } from "@/lib/types/domain";

export interface ValidatedFinding {
  fingerprint: string;
  title: string;
  description: string;
  severity: Severity;
  confidence: number;
  category: string;
  filePath: string;
  startLine: number | null;
  endLine: number | null;
  evidenceRedacted: string;
  reasoningSummary: string;
  remediation: string;
  verificationStatus: Exclude<VerificationStatus, "rejected">;
  source: "deterministic" | "ai";
  citation: {
    policyChunkId: string;
    controlId: string;
    sectionRef: string;
    quotedExcerpt: string;
    relevanceNote: string;
  } | null;
}

export interface RejectedCandidateInfo {
  title: string;
  reason: string;
}

export interface ResultGateOutput {
  findings: ValidatedFinding[];
  rejected: RejectedCandidateInfo[];
}

function calibrateConfidence(params: {
  hasValidLineRange: boolean;
  isDeterministic: boolean;
  citedChunk: RetrievedPolicyChunk | null;
  verifierVerdict: VerificationStatus;
}): number {
  let score = 20;
  if (params.hasValidLineRange) score += 25;
  if (params.isDeterministic) score += 25;
  if (params.citedChunk) {
    score += params.citedChunk.similarity >= 0.55 ? 20 : 10;
  }
  if (params.verifierVerdict === "verified") {
    score += 20;
  }

  const clamped = Math.max(0, Math.min(100, score));
  if (params.verifierVerdict === "uncertain") {
    return Math.min(55, clamped);
  }
  return clamped;
}

function buildFingerprint(
  category: string,
  filePath: string,
  startLine: number | null,
  evidenceRedacted: string,
): string {
  return crypto
    .createHash("sha256")
    .update(
      `${category}::${filePath}::${startLine ?? 0}::${evidenceRedacted.trim()}`,
    )
    .digest("hex")
    .slice(0, 32);
}

/**
 * Deterministic Result Gate enforcing evidence, diff-line mapping, approved
 * policy citations, secret redaction, and conservative uncertainty routing.
 */
export function applyResultGate(params: {
  candidates: CandidateFindingProposal[];
  decisionsByIndex: Map<number, VerifierDecision>;
  redactedFiles: NormalizedDiffFile[];
  retrievedChunks: RetrievedPolicyChunk[];
}): ResultGateOutput {
  const fileMap = new Map(params.redactedFiles.map((f) => [f.filename, f]));
  const chunkMap = new Map(params.retrievedChunks.map((c) => [c.chunkId, c]));

  const findings: ValidatedFinding[] = [];
  const rejected: RejectedCandidateInfo[] = [];
  const seenFingerprints = new Set<string>();

  params.candidates.forEach((candidate, idx) => {
    const decision = params.decisionsByIndex.get(idx);

    if (decision && decision.verdict === "rejected") {
      rejected.push({
        title: candidate.title,
        reason: `verifier_rejected: ${decision.rationale}`,
      });
      return;
    }

    if (
      decision &&
      (!decision.evidenceValid || !decision.citationValid || !decision.remediationSafe)
    ) {
      rejected.push({
        title: candidate.title,
        reason: "verifier_failed_evidence_or_citation_check",
      });
      return;
    }

    const file = fileMap.get(candidate.filePath);
    if (!file || file.addedLines.length === 0) {
      rejected.push({
        title: candidate.title,
        reason: "file_not_in_changed_diff",
      });
      return;
    }

    let hasValidLineRange = false;
    if (candidate.startLine !== null || candidate.endLine !== null) {
      const start = candidate.startLine ?? candidate.endLine ?? 0;
      const end = candidate.endLine ?? candidate.startLine ?? 0;
      if (!isLineRangeInChangedDiff(file.changedLineRanges, start, end)) {
        rejected.push({
          title: candidate.title,
          reason: "line_range_outside_changed_lines",
        });
        return;
      }
      hasValidLineRange = true;
    }

    const evidenceRedacted = redactSecrets(candidate.evidenceExcerpt).trim();
    if (evidenceRedacted.length < 3) {
      rejected.push({
        title: candidate.title,
        reason: "missing_code_evidence",
      });
      return;
    }

    // Validate cited policy chunk exists in retrieved approved records.
    let citedChunk: RetrievedPolicyChunk | null = null;
    if (candidate.citedChunkId) {
      citedChunk = chunkMap.get(candidate.citedChunkId) ?? null;
      if (!citedChunk) {
        rejected.push({
          title: candidate.title,
          reason: "invalid_or_unapproved_policy_citation",
        });
        return;
      }
    } else if (candidate.source === "ai") {
      // AI findings claiming a policy violation cannot be published without a stored citation.
      rejected.push({
        title: candidate.title,
        reason: "missing_policy_citation",
      });
      return;
    }

    const verifierVerdict = decision?.verdict ?? "uncertain";
    const confidence = calibrateConfidence({
      hasValidLineRange,
      isDeterministic: candidate.source === "deterministic",
      citedChunk,
      verifierVerdict,
    });

    const verificationStatus: Exclude<VerificationStatus, "rejected"> =
      verifierVerdict === "uncertain" || confidence < 60
        ? "uncertain"
        : "verified";

    let severity: Severity = decision?.adjustedSeverity ?? candidate.severity;
    if (
      verificationStatus === "uncertain" &&
      candidate.source === "ai" &&
      (severity === "critical" || severity === "high")
    ) {
      severity = "medium";
    }

    const reasoningSummary = redactSecrets(
      decision?.rationale
        ? `${candidate.reasoningSummary} Verifier: ${decision.rationale}`
        : candidate.reasoningSummary,
    );

    const fingerprint = buildFingerprint(
      candidate.category,
      candidate.filePath,
      candidate.startLine,
      evidenceRedacted,
    );

    if (seenFingerprints.has(fingerprint)) {
      return;
    }
    seenFingerprints.add(fingerprint);

    findings.push({
      fingerprint,
      title: candidate.title,
      description: candidate.description,
      severity,
      confidence,
      category: candidate.category,
      filePath: candidate.filePath,
      startLine: candidate.startLine,
      endLine: candidate.endLine,
      evidenceRedacted,
      reasoningSummary,
      remediation: redactSecrets(candidate.remediation),
      verificationStatus,
      source: candidate.source,
      citation: citedChunk
        ? {
            policyChunkId: citedChunk.chunkId,
            controlId: citedChunk.controlId,
            sectionRef: citedChunk.sectionRef,
            quotedExcerpt: citedChunk.content.slice(0, 400),
            relevanceNote: `Matched ${citedChunk.controlId} (${citedChunk.sectionRef})`,
          }
        : null,
    });
  });

  return { findings, rejected };
}
