import "server-only";

import type { Octokit } from "@octokit/rest";
import {
  classifyGitHubApiError,
  createInstallationOctokit,
} from "@/lib/github/app-client";
import { parseRepoFullName } from "@/lib/github/pr-diff";
import type { ValidatedFinding } from "@/lib/analysis/result-gate";
import { redactSecrets } from "@/lib/analysis/secret-scanner";
import type { ReviewSummaryPayload } from "@/lib/db/persist-review";

export const CHECK_RUN_NAME = "AegisSpec Security & Policy Review";

export interface CheckRunPublishInput {
  githubInstallationId: number;
  repositoryFullName: string;
  reviewId: string;
  headSha: string;
  findings: ValidatedFinding[];
  summary: ReviewSummaryPayload;
  policyPackVersion: string;
  appBaseUrl?: string;
}

export interface CheckRunPublishResult {
  status: "published" | "failed_permanent" | "failed_transient";
  action?: "created" | "updated";
  checkRunId?: number;
  detailsUrl: string;
  conclusion?: "success" | "neutral" | "action_required";
}

function resolveAppBaseUrl(override?: string): string {
  const base = (
    override ??
    process.env.NEXT_PUBLIC_APP_URL ??
    "http://localhost:3000"
  ).trim();
  return base.replace(/\/+$/, "");
}

function determineConclusion(
  findings: ValidatedFinding[],
): "success" | "neutral" | "action_required" {
  if (findings.length === 0) {
    return "success";
  }

  const hasVerifiedHighOrCritical = findings.some(
    (f) =>
      f.verificationStatus === "verified" &&
      (f.severity === "critical" || f.severity === "high"),
  );

  return hasVerifiedHighOrCritical ? "action_required" : "neutral";
}

function mapAnnotationLevel(
  severity: ValidatedFinding["severity"],
): "failure" | "warning" | "notice" {
  if (severity === "critical" || severity === "high") return "failure";
  if (severity === "medium" || severity === "low") return "warning";
  return "notice";
}

export function buildCheckRunPayload(input: CheckRunPublishInput) {
  const detailsUrl = `${resolveAppBaseUrl(input.appBaseUrl)}/reviews/${input.reviewId}`;
  const conclusion = determineConclusion(input.findings);
  const count = input.findings.length;

  const title =
    count === 0
      ? "No potential control gaps detected in changed lines"
      : `${count} potential control ${count === 1 ? "gap" : "gaps"} flagged for review`;

  const counts = input.summary.severityCounts;
  const lines = [
    `### AegisSpec Review Summary`,
    ``,
    `- **Policy pack:** \`${input.policyPackVersion}\``,
    `- **Findings:** ${count} total (${input.summary.verifiedCount} verified, ${input.summary.uncertainCount} needs human review)`,
    `- **Severity breakdown:** Critical ${counts.critical} · High ${counts.high} · Medium ${counts.medium} · Low ${counts.low} · Info ${counts.info}`,
    `- **Files analyzed:** ${input.summary.filesAnalyzed} (${input.summary.excludedFilesCount} excluded${input.summary.truncated ? ", diff truncated" : ""})`,
  ];

  if (!input.summary.aiAvailable) {
    lines.push(
      `- **Note:** AI model analysis was unavailable; deterministic secret hygiene results are shown.`,
    );
  }

  lines.push(
    ``,
    `[Inspect full evidence, policy citations, and human disposition controls in AegisSpec](${detailsUrl})`,
    ``,
    `> *AegisSpec is an assistive review tool. It does not provide legal advice or certify compliance.*`,
  );

  // Only emit line annotations for verified findings with valid changed-line coordinates.
  const annotations = input.findings
    .filter(
      (f) =>
        f.verificationStatus === "verified" &&
        f.startLine !== null &&
        f.endLine !== null &&
        f.startLine >= 1 &&
        f.endLine >= f.startLine,
    )
    .slice(0, 50)
    .map((f) => ({
      path: f.filePath,
      start_line: f.startLine!,
      end_line: f.endLine!,
      annotation_level: mapAnnotationLevel(f.severity),
      title: `${f.title}${f.citation ? ` (${f.citation.controlId})` : ""}`.slice(
        0,
        255,
      ),
      message: redactSecrets(
        `${f.description}\n\nEvidence (redacted): ${f.evidenceRedacted}\nSuggested remediation: ${f.remediation}`,
      ).slice(0, 2000),
    }));

  return {
    detailsUrl,
    conclusion,
    payload: {
      name: CHECK_RUN_NAME,
      head_sha: input.headSha,
      external_id: input.reviewId,
      details_url: detailsUrl,
      status: "completed" as const,
      conclusion,
      output: {
        title,
        summary: lines.join("\n"),
        annotations,
      },
    },
  };
}

/**
 * Create or update a GitHub Check Run idempotently for the exact head SHA.
 */
export async function publishGitHubCheckRun(
  input: CheckRunPublishInput,
  octokitOverride?: Octokit,
): Promise<CheckRunPublishResult> {
  const { owner, repo } = parseRepoFullName(input.repositoryFullName);
  const octokit =
    octokitOverride ?? createInstallationOctokit(input.githubInstallationId);
  const built = buildCheckRunPayload(input);

  try {
    const existingList = await octokit.rest.checks.listForRef({
      owner,
      repo,
      ref: input.headSha,
      check_name: CHECK_RUN_NAME,
      per_page: 10,
    });

    const existing = existingList.data.check_runs.find(
      (run) => run.name === CHECK_RUN_NAME,
    );

    if (existing) {
      const updated = await octokit.rest.checks.update({
        owner,
        repo,
        check_run_id: existing.id,
        name: built.payload.name,
        external_id: built.payload.external_id,
        details_url: built.payload.details_url,
        status: built.payload.status,
        conclusion: built.payload.conclusion,
        output: built.payload.output,
      });

      return {
        status: "published",
        action: "updated",
        checkRunId: updated.data.id,
        detailsUrl: built.detailsUrl,
        conclusion: built.conclusion,
      };
    }

    const created = await octokit.rest.checks.create({
      owner,
      repo,
      ...built.payload,
    });

    return {
      status: "published",
      action: "created",
      checkRunId: created.data.id,
      detailsUrl: built.detailsUrl,
      conclusion: built.conclusion,
    };
  } catch (err) {
    const kind = classifyGitHubApiError(err);
    if (kind === "revoked_or_not_found") {
      return {
        status: "failed_permanent",
        detailsUrl: built.detailsUrl,
      };
    }
    return {
      status: "failed_transient",
      detailsUrl: built.detailsUrl,
    };
  }
}
