import "server-only";

import type { AppSupabaseClient } from "@/lib/db/queries";
import {
  normalizePullRequestDiff,
  type NormalizedPullRequestDiff,
  type RawPullRequestFile,
} from "@/lib/analysis/diff-normalizer";
import {
  redactNormalizedFiles,
  scanDiffForSecrets,
  type DeterministicSecretFinding,
} from "@/lib/analysis/secret-scanner";
import { fetchPullRequestDiffFiles } from "@/lib/github/pr-diff";
import { JobProcessingError } from "@/lib/worker/runner";

export type DiffFilesFetcher = (
  githubInstallationId: number,
  repositoryFullName: string,
  prNumber: number,
) => Promise<RawPullRequestFile[]>;

export interface IntakeResult {
  reviewId: string;
  repositoryId: string;
  installationId: string;
  githubInstallationId: number;
  repositoryFullName: string;
  githubPrNumber: number;
  headSha: string;
  prTitle: string | null;
  normalizedDiff: NormalizedPullRequestDiff;
  deterministicFindings: DeterministicSecretFinding[];
}

/**
 * Ingest changed PR files, enforce size limits/exclusions, run deterministic
 * secret checks, and immediately redact secrets before downstream stages.
 */
export async function ingestAndScanPullRequest(
  admin: AppSupabaseClient,
  reviewId: string,
  fetchDiffFiles: DiffFilesFetcher = fetchPullRequestDiffFiles,
): Promise<IntakeResult> {
  const { data: review, error: revErr } = await admin
    .from("pull_request_reviews")
    .select("id, repository_id, github_pr_number, head_sha, title")
    .eq("id", reviewId)
    .maybeSingle();

  if (revErr || !review) {
    throw new JobProcessingError(
      "REVIEW_NOT_FOUND",
      "Pull request review record not found.",
      false,
    );
  }

  const { data: repo, error: repoErr } = await admin
    .from("repositories")
    .select("id, installation_id, full_name")
    .eq("id", review.repository_id)
    .maybeSingle();

  if (repoErr || !repo) {
    throw new JobProcessingError(
      "REPOSITORY_NOT_FOUND",
      "Connected repository not found.",
      false,
    );
  }

  const { data: inst, error: instErr } = await admin
    .from("github_installations")
    .select("id, github_installation_id, status")
    .eq("id", repo.installation_id)
    .maybeSingle();

  if (instErr || !inst || inst.status !== "active") {
    throw new JobProcessingError(
      "INSTALLATION_INACTIVE",
      "GitHub installation is inactive or removed.",
      false,
    );
  }

  const rawFiles = await fetchDiffFiles(
    inst.github_installation_id,
    repo.full_name,
    review.github_pr_number,
  );

  const normalized = normalizePullRequestDiff(rawFiles);
  const deterministicFindings = scanDiffForSecrets(normalized.files);
  const redactedFiles = redactNormalizedFiles(normalized.files);

  return {
    reviewId: review.id,
    repositoryId: repo.id,
    installationId: inst.id,
    githubInstallationId: inst.github_installation_id,
    repositoryFullName: repo.full_name,
    githubPrNumber: review.github_pr_number,
    headSha: review.head_sha,
    prTitle: review.title,
    normalizedDiff: {
      ...normalized,
      files: redactedFiles,
    },
    deterministicFindings,
  };
}
