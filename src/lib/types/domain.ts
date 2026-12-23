import { z } from "zod";

export const reviewStatusSchema = z.enum([
  "queued",
  "analyzing",
  "completed",
  "failed",
  "cancelled",
]);
export type ReviewStatus = z.infer<typeof reviewStatusSchema>;

export const severitySchema = z.enum([
  "critical",
  "high",
  "medium",
  "low",
  "info",
]);
export type Severity = z.infer<typeof severitySchema>;

export const verificationStatusSchema = z.enum([
  "verified",
  "rejected",
  "uncertain",
]);
export type VerificationStatus = z.infer<typeof verificationStatusSchema>;

export const dispositionSchema = z.enum([
  "open",
  "valid",
  "false_positive",
  "accepted_risk",
  "resolved",
]);
export type Disposition = z.infer<typeof dispositionSchema>;

export type ConfidenceBand = "high" | "medium" | "low";

export interface ConfidenceBandMeta {
  band: ConfidenceBand;
  label: string;
}

/**
 * Map a 0-100 score into the initial UI confidence bands specified in DESIGN.md.
 * These are UI triage bands, not calibrated statistical probabilities.
 */
export function getConfidenceBand(score: number): ConfidenceBandMeta {
  const clamped = Math.max(0, Math.min(100, Math.round(score)));
  if (clamped >= 85) {
    return { band: "high", label: "High confidence" };
  }
  if (clamped >= 60) {
    return { band: "medium", label: "Medium confidence" };
  }
  return { band: "low", label: "Low confidence — human review" };
}

export interface ReviewListItem {
  id: string;
  repositoryId: string;
  repositoryFullName: string;
  githubPrNumber: number;
  title: string;
  branchName: string;
  headSha: string;
  status: ReviewStatus;
  findingsCount: number;
  openFindingsCount: number;
  highestSeverity: Severity | null;
  updatedAt: string;
}

export interface DashboardMetrics {
  repositoriesConnected: number;
  prsReviewed: number;
  openFindings: number;
  findingsAwaitingReview: number;
}
