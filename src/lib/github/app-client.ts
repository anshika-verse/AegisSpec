import "server-only";

import { Octokit } from "@octokit/rest";
import { createAppAuth } from "@octokit/auth-app";

export interface GitHubAppConfig {
  appId: string;
  privateKey: string;
  slug: string;
}

export interface GitHubInstallationMetadata {
  githubInstallationId: number;
  accountLogin: string;
  accountType: string | null;
  status: "active" | "suspended";
  permissions: Record<string, string | undefined>;
}

export interface GitHubRepositoryMetadata {
  githubRepoId: number;
  fullName: string;
  defaultBranch: string | null;
  isPrivate: boolean;
}

export function getGitHubAppConfig(): GitHubAppConfig | null {
  const appId = process.env.GITHUB_APP_ID?.trim();
  const rawKey = process.env.GITHUB_APP_PRIVATE_KEY?.trim();
  const slug = process.env.GITHUB_APP_SLUG?.trim() ?? "";

  if (!appId || !rawKey) {
    return null;
  }

  // Support PEM keys stored with escaped "\n" in environment variables.
  const privateKey = rawKey.replace(/\\n/g, "\n");
  return { appId, privateKey, slug };
}

export function isGitHubAppConfigured(): boolean {
  return getGitHubAppConfig() !== null;
}

/**
 * Create an Octokit client authenticated as the GitHub App (JWT).
 * Credentials remain strictly in memory for the current request.
 */
export function createAppOctokit(): Octokit {
  const config = getGitHubAppConfig();
  if (!config) {
    throw new Error("GitHub App credentials are not configured.");
  }

  return new Octokit({
    authStrategy: createAppAuth,
    auth: {
      appId: config.appId,
      privateKey: config.privateKey,
    },
    request: {
      timeout: 15_000,
    },
  });
}

/**
 * Create an Octokit client authenticated with a short-lived installation token.
 * The token is minted on demand in memory and never persisted or logged.
 */
export function createInstallationOctokit(
  githubInstallationId: number,
): Octokit {
  const config = getGitHubAppConfig();
  if (!config) {
    throw new Error("GitHub App credentials are not configured.");
  }

  return new Octokit({
    authStrategy: createAppAuth,
    auth: {
      appId: config.appId,
      privateKey: config.privateKey,
      installationId: githubInstallationId,
    },
    request: {
      timeout: 15_000,
    },
  });
}

export function classifyGitHubApiError(
  error: unknown,
): "revoked_or_not_found" | "rate_limited" | "unknown" {
  const status =
    typeof error === "object" && error !== null && "status" in error
      ? Number((error as { status: unknown }).status)
      : 0;

  if (status === 401 || status === 403 || status === 404) {
    return "revoked_or_not_found";
  }
  if (status === 429) {
    return "rate_limited";
  }
  return "unknown";
}

/**
 * Fetch installation metadata from GitHub using App JWT authentication.
 */
export async function fetchInstallationMetadata(
  githubInstallationId: number,
): Promise<GitHubInstallationMetadata> {
  const appOctokit = createAppOctokit();
  const { data } = await appOctokit.rest.apps.getInstallation({
    installation_id: githubInstallationId,
  });

  const account = data.account;
  const accountLogin =
    account && "login" in account
      ? account.login
      : account && "name" in account
        ? account.name
        : "unknown";
  const accountType =
    account && "type" in account && typeof account.type === "string"
      ? account.type
      : null;

  return {
    githubInstallationId: data.id,
    accountLogin,
    accountType,
    status: data.suspended_at ? "suspended" : "active",
    permissions: (data.permissions ?? {}) as Record<string, string | undefined>,
  };
}

/**
 * List repositories accessible to an installation using pagination and a
 * short-lived in-memory installation access token.
 */
export async function listInstallationRepositories(
  githubInstallationId: number,
): Promise<GitHubRepositoryMetadata[]> {
  const octokit = createInstallationOctokit(githubInstallationId);
  const repos = await octokit.paginate(
    octokit.rest.apps.listReposAccessibleToInstallation,
    { per_page: 100 },
  );

  return repos.map((repo) => ({
    githubRepoId: repo.id,
    fullName: repo.full_name,
    defaultBranch: repo.default_branch ?? null,
    isPrivate: Boolean(repo.private),
  }));
}

/**
 * Verify via the user's OAuth token whether they have access to githubInstallationId.
 */
export async function userCanAccessGitHubInstallation(
  providerToken: string,
  githubInstallationId: number,
): Promise<boolean> {
  const userOctokit = new Octokit({
    auth: providerToken,
    request: { timeout: 10_000 },
  });

  const installations = await userOctokit.paginate(
    userOctokit.rest.apps.listInstallationsForAuthenticatedUser,
    { per_page: 100 },
  );

  return installations.some((inst) => inst.id === githubInstallationId);
}
