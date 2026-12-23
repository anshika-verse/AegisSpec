import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { Database } from "@/lib/supabase/database.types";
import type {
  DashboardMetrics,
  ReviewListItem,
  ReviewStatus,
  Severity,
} from "@/lib/types/domain";

export type AppSupabaseClient = SupabaseClient<Database>;

const uuidSchema = z.string().uuid();

const SEVERITY_RANK: Record<Severity, number> = {
  critical: 5,
  high: 4,
  medium: 3,
  low: 2,
  info: 1,
};

function maxSeverity(severities: Severity[]): Severity | null {
  let highest: Severity | null = null;
  for (const s of severities) {
    if (!highest || SEVERITY_RANK[s] > SEVERITY_RANK[highest]) {
      highest = s;
    }
  }
  return highest;
}

export interface UserDashboardData {
  metrics: DashboardMetrics;
  reviews: ReviewListItem[];
}

/**
 * Fetch tenant-scoped dashboard metrics and recent PR reviews for an authenticated user.
 * Enforces explicit ownership filtering on top of Postgres RLS.
 */
export async function getDashboardDataForUser(
  supabase: AppSupabaseClient,
  userId: string,
  options?: {
    repositoryId?: string;
    status?: ReviewStatus;
    limit?: number;
  },
): Promise<UserDashboardData> {
  const { data: installations, error: instError } = await supabase
    .from("github_installations")
    .select("id")
    .eq("owner_user_id", userId)
    .neq("status", "removed");

  if (instError) {
    throw new Error("Failed to load installations.");
  }

  const installationIds = (installations ?? []).map((item) => item.id);
  if (installationIds.length === 0) {
    return {
      metrics: {
        repositoriesConnected: 0,
        prsReviewed: 0,
        openFindings: 0,
        findingsAwaitingReview: 0,
      },
      reviews: [],
    };
  }

  let repoQuery = supabase
    .from("repositories")
    .select("id, full_name, default_branch, installation_id")
    .in("installation_id", installationIds);

  if (options?.repositoryId) {
    repoQuery = repoQuery.eq("id", options.repositoryId);
  }

  const { data: repositories, error: repoError } = await repoQuery;
  if (repoError) {
    throw new Error("Failed to load repositories.");
  }

  const repoList = repositories ?? [];
  const repoMap = new Map(repoList.map((r) => [r.id, r]));
  const repoIds = repoList.map((r) => r.id);

  if (repoIds.length === 0) {
    return {
      metrics: {
        repositoriesConnected: 0,
        prsReviewed: 0,
        openFindings: 0,
        findingsAwaitingReview: 0,
      },
      reviews: [],
    };
  }

  const limit = Math.min(Math.max(options?.limit ?? 25, 1), 100);
  let reviewQuery = supabase
    .from("pull_request_reviews")
    .select(
      "id, repository_id, github_pr_number, head_sha, title, status, updated_at",
    )
    .in("repository_id", repoIds)
    .order("updated_at", { ascending: false })
    .limit(limit);

  if (options?.status) {
    reviewQuery = reviewQuery.eq("status", options.status);
  }

  const { data: reviewRows, error: reviewError } = await reviewQuery;
  if (reviewError) {
    throw new Error("Failed to load pull request reviews.");
  }

  const reviews = reviewRows ?? [];
  const reviewIds = reviews.map((r) => r.id);

  const findingsByReview = new Map<
    string,
    Array<{ severity: Severity; disposition: string }>
  >();

  if (reviewIds.length > 0) {
    const { data: findingRows, error: findingError } = await supabase
      .from("findings")
      .select("review_id, severity, disposition")
      .in("review_id", reviewIds);

    if (findingError) {
      throw new Error("Failed to load findings summary.");
    }

    for (const row of findingRows ?? []) {
      const list = findingsByReview.get(row.review_id) ?? [];
      list.push({
        severity: row.severity,
        disposition: row.disposition,
      });
      findingsByReview.set(row.review_id, list);
    }
  }

  let totalOpenFindings = 0;
  let totalAwaitingReview = 0;

  const items: ReviewListItem[] = reviews.map((row) => {
    const repo = repoMap.get(row.repository_id);
    const reviewFindings = findingsByReview.get(row.id) ?? [];
    const openCount = reviewFindings.filter(
      (f) => f.disposition === "open",
    ).length;

    totalOpenFindings += openCount;
    totalAwaitingReview += openCount;

    return {
      id: row.id,
      repositoryId: row.repository_id,
      repositoryFullName: repo?.full_name ?? "unknown/repository",
      githubPrNumber: row.github_pr_number,
      title: row.title ?? `Pull request #${row.github_pr_number}`,
      branchName: repo?.default_branch ?? "head",
      headSha: row.head_sha,
      status: row.status,
      findingsCount: reviewFindings.length,
      openFindingsCount: openCount,
      highestSeverity: maxSeverity(reviewFindings.map((f) => f.severity)),
      updatedAt: row.updated_at,
    };
  });

  return {
    metrics: {
      repositoriesConnected: repoList.length,
      prsReviewed: items.length,
      openFindings: totalOpenFindings,
      findingsAwaitingReview: totalAwaitingReview,
    },
    reviews: items,
  };
}

export interface ReviewDetailRecord {
  id: string;
  repositoryId: string;
  repositoryFullName: string;
  githubPrNumber: number;
  headSha: string;
  baseSha: string | null;
  title: string | null;
  authorLogin: string | null;
  status: ReviewStatus;
  policyPackVersion: string | null;
  errorCode: string | null;
  errorMessageSafe: string | null;
  updatedAt: string;
}

/**
 * Fetch a single PR review only if its repository's installation is owned by userId.
 */
export async function getReviewByIdForUser(
  supabase: AppSupabaseClient,
  userId: string,
  reviewId: string,
): Promise<ReviewDetailRecord | null> {
  if (!uuidSchema.safeParse(reviewId).success) {
    return null;
  }

  const { data: review, error: reviewError } = await supabase
    .from("pull_request_reviews")
    .select(
      "id, repository_id, github_pr_number, head_sha, base_sha, title, author_login, status, policy_pack_version, error_code, error_message_safe, updated_at",
    )
    .eq("id", reviewId)
    .maybeSingle();

  if (reviewError) {
    throw new Error("Failed to load pull request review.");
  }

  if (!review) {
    return null;
  }

  const { data: repo, error: repoError } = await supabase
    .from("repositories")
    .select("id, full_name, installation_id")
    .eq("id", review.repository_id)
    .maybeSingle();

  if (repoError || !repo) {
    return null;
  }

  const { data: installation, error: instError } = await supabase
    .from("github_installations")
    .select("id, owner_user_id")
    .eq("id", repo.installation_id)
    .eq("owner_user_id", userId)
    .maybeSingle();

  if (instError || !installation) {
    return null;
  }

  return {
    id: review.id,
    repositoryId: review.repository_id,
    repositoryFullName: repo.full_name,
    githubPrNumber: review.github_pr_number,
    headSha: review.head_sha,
    baseSha: review.base_sha,
    title: review.title,
    authorLogin: review.author_login,
    status: review.status,
    policyPackVersion: review.policy_pack_version,
    errorCode: review.error_code ?? null,
    errorMessageSafe: review.error_message_safe ?? null,
    updatedAt: review.updated_at,
  };
}
