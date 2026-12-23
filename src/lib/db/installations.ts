import type { AppSupabaseClient } from "@/lib/db/queries";
import type {
  GitHubInstallationMetadata,
  GitHubRepositoryMetadata,
} from "@/lib/github/app-client";

export interface ConnectedInstallationItem {
  id: string;
  githubInstallationId: number;
  accountLogin: string;
  accountType: string | null;
  status: "active" | "suspended" | "removed";
  updatedAt: string;
}

export interface ConnectedRepositoryItem {
  id: string;
  installationId: string;
  githubInstallationId: number;
  githubRepoId: number;
  fullName: string;
  defaultBranch: string | null;
  isPrivate: boolean;
  installationStatus: "active" | "suspended" | "removed";
  connectedAt: string;
}

/**
 * List installations and connected repositories owned by the authenticated user.
 */
export async function listConnectedRepositoriesForUser(
  supabase: AppSupabaseClient,
  userId: string,
): Promise<{
  installations: ConnectedInstallationItem[];
  repositories: ConnectedRepositoryItem[];
}> {
  const { data: instRows, error: instError } = await supabase
    .from("github_installations")
    .select(
      "id, github_installation_id, account_login, account_type, status, updated_at",
    )
    .eq("owner_user_id", userId)
    .neq("status", "removed")
    .order("updated_at", { ascending: false });

  if (instError) {
  console.error("INST ERROR:", instError);
  throw new Error(`Failed to load GitHub installations: ${instError.message}`);
}

  const installations: ConnectedInstallationItem[] = (instRows ?? []).map(
    (row) => ({
      id: row.id,
      githubInstallationId: row.github_installation_id,
      accountLogin: row.account_login,
      accountType: row.account_type,
      status: row.status,
      updatedAt: row.updated_at,
    }),
  );

  if (installations.length === 0) {
    return { installations: [], repositories: [] };
  }

  const instMap = new Map(installations.map((i) => [i.id, i]));
  const { data: repoRows, error: repoError } = await supabase
    .from("repositories")
    .select(
      "id, installation_id, github_repo_id, full_name, default_branch, is_private, connected_at",
    )
    .in(
      "installation_id",
      installations.map((i) => i.id),
    )
    .order("full_name", { ascending: true });

  if (repoError) {
    throw new Error("Failed to load connected repositories.");
  }

  const repositories: ConnectedRepositoryItem[] = (repoRows ?? []).map(
    (row) => {
      const inst = instMap.get(row.installation_id);
      return {
        id: row.id,
        installationId: row.installation_id,
        githubInstallationId: inst?.githubInstallationId ?? 0,
        githubRepoId: row.github_repo_id,
        fullName: row.full_name,
        defaultBranch: row.default_branch,
        isPrivate: row.is_private,
        installationStatus: inst?.status ?? "active",
        connectedAt: row.connected_at,
      };
    },
  );

  return { installations, repositories };
}

/**
 * Persist installation metadata and accessible repositories for an installation owner.
 * Never persists installation access tokens.
 */
export async function syncInstallationAndRepositories(
  supabase: AppSupabaseClient,
  userId: string,
  installation: GitHubInstallationMetadata,
  repos: GitHubRepositoryMetadata[],
): Promise<{ installationId: string; syncedCount: number }> {
  const { data: upsertedInst, error: instError } = await supabase
    .from("github_installations")
    .upsert(
      {
        owner_user_id: userId,
        github_installation_id: installation.githubInstallationId,
        account_login: installation.accountLogin,
        account_type: installation.accountType,
        status: installation.status,
      },
      { onConflict: "github_installation_id" },
    )
    .select("id")
    .single();

  if (instError || !upsertedInst) {
    throw new Error("Failed to save GitHub installation metadata.");
  }

  const installationId = upsertedInst.id;

  if (repos.length > 0) {
    const rows = repos.map((repo) => ({
      installation_id: installationId,
      github_repo_id: repo.githubRepoId,
      full_name: repo.fullName,
      default_branch: repo.defaultBranch,
      is_private: repo.isPrivate,
    }));

    const { error: repoError } = await supabase
      .from("repositories")
      .upsert(rows, { onConflict: "github_repo_id" });

    if (repoError) {
      throw new Error("Failed to save connected repositories.");
    }
  }

  // Remove stale repositories no longer accessible under this installation.
  const activeRepoIds = new Set(repos.map((r) => r.githubRepoId));
  const { data: existingRepos } = await supabase
    .from("repositories")
    .select("id, github_repo_id")
    .eq("installation_id", installationId);

  const staleIds = (existingRepos ?? [])
    .filter((r) => !activeRepoIds.has(r.github_repo_id))
    .map((r) => r.id);

  if (staleIds.length > 0) {
    await supabase.from("repositories").delete().in("id", staleIds);
  }

  return { installationId, syncedCount: repos.length };
}

/**
 * Disconnect a single repository only if its installation belongs to userId.
 */
export async function disconnectRepositoryForUser(
  supabase: AppSupabaseClient,
  userId: string,
  repositoryId: string,
): Promise<{ id: string; installationId: string; fullName: string } | null> {
  const { data: repo, error: repoError } = await supabase
    .from("repositories")
    .select("id, installation_id, full_name")
    .eq("id", repositoryId)
    .maybeSingle();

  if (repoError || !repo) {
    return null;
  }

  const { data: inst, error: instError } = await supabase
    .from("github_installations")
    .select("id, owner_user_id")
    .eq("id", repo.installation_id)
    .eq("owner_user_id", userId)
    .maybeSingle();

  if (instError || !inst) {
    return null;
  }

  const { error: delError } = await supabase
    .from("repositories")
    .delete()
    .eq("id", repo.id);

  if (delError) {
    throw new Error("Failed to disconnect repository.");
  }

  return {
    id: repo.id,
    installationId: repo.installation_id,
    fullName: repo.full_name,
  };
}
