import "server-only";

import {
  classifyGitHubApiError,
  createInstallationOctokit,
} from "@/lib/github/app-client";
import type { RawPullRequestFile } from "@/lib/analysis/diff-normalizer";
import { JobProcessingError } from "@/lib/worker/runner";

export function parseRepoFullName(fullName: string): {
  owner: string;
  repo: string;
} {
  const parts = fullName.split("/");
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    throw new JobProcessingError(
      "INVALID_REPOSITORY_NAME",
      "Repository full_name is invalid.",
      false,
    );
  }
  return { owner: parts[0], repo: parts[1] };
}

/**
 * Fetch changed files and patch hunks for a PR using a short-lived installation token.
 */
export async function fetchPullRequestDiffFiles(
  githubInstallationId: number,
  repositoryFullName: string,
  prNumber: number,
): Promise<RawPullRequestFile[]> {
  const { owner, repo } = parseRepoFullName(repositoryFullName);
  const octokit = createInstallationOctokit(githubInstallationId);

  try {
    const files = await octokit.paginate(octokit.rest.pulls.listFiles, {
      owner,
      repo,
      pull_number: prNumber,
      per_page: 100,
    });

    return files.map((file) => ({
      filename: file.filename,
      status: file.status,
      additions: file.additions,
      deletions: file.deletions,
      patch: file.patch ?? null,
    }));
  } catch (err) {
    const kind = classifyGitHubApiError(err);
    if (kind === "revoked_or_not_found") {
      throw new JobProcessingError(
        "GITHUB_PR_ACCESS_DENIED",
        "GitHub installation or pull request is inaccessible.",
        false,
      );
    }
    throw new JobProcessingError(
      "GITHUB_DIFF_FETCH_FAILED",
      "Temporary GitHub API error while fetching pull request diff.",
      true,
    );
  }
}
