import { apiError, apiSuccess } from "@/lib/api/response";
import { checkMutationRateLimit } from "@/lib/api/rate-limit";
import { requireAuthenticatedUser } from "@/lib/supabase/server";
import {
  listConnectedRepositoriesForUser,
  syncInstallationAndRepositories,
} from "@/lib/db/installations";
import {
  classifyGitHubApiError,
  fetchInstallationMetadata,
  listInstallationRepositories,
} from "@/lib/github/app-client";
import { recordAuditEvent } from "@/lib/db/audit";

export async function POST() {
  const auth = await requireAuthenticatedUser();
  if (!auth) {
    return apiError("UNAUTHORIZED", "Authentication required.", 401);
  }

  const rateLimit = checkMutationRateLimit(`repo-sync:${auth.user.id}`, 10, 60_000);
  if (!rateLimit.allowed) {
    return apiError(
      "RATE_LIMITED",
      "Too many repository sync requests. Please wait briefly.",
      429,
    );
  }

  try {
    const { installations } = await listConnectedRepositoriesForUser(
      auth.supabase,
      auth.user.id,
    );

    let syncedRepositories = 0;
    let revokedInstallations = 0;

    for (const inst of installations) {
      if (inst.status === "removed") continue;

      try {
        const metadata = await fetchInstallationMetadata(
          inst.githubInstallationId,
        );
        const repos = await listInstallationRepositories(
          inst.githubInstallationId,
        );
        const res = await syncInstallationAndRepositories(
          auth.supabase,
          auth.user.id,
          metadata,
          repos,
        );
        syncedRepositories += res.syncedCount;
      } catch (err) {
        if (classifyGitHubApiError(err) === "revoked_or_not_found") {
          await auth.supabase
            .from("github_installations")
            .update({ status: "removed" })
            .eq("id", inst.id)
            .eq("owner_user_id", auth.user.id);
          revokedInstallations += 1;

          await recordAuditEvent({
            installationId: inst.id,
            actorType: "system",
            actorId: auth.user.id,
            eventType: "installation.revoked_detected",
            detailsRedacted: {
              githubInstallationId: inst.githubInstallationId,
            },
          });
        } else {
          throw err;
        }
      }
    }

    return apiSuccess({
      syncedRepositories,
      revokedInstallations,
    });
  } catch {
    return apiError(
      "INTERNAL_ERROR",
      "Failed to sync GitHub repositories.",
      500,
    );
  }
}
