import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireAuthenticatedUser } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { verifySignedInstallState } from "@/lib/github/install-state";
import { evaluateLeastPrivilegePermissions } from "@/lib/github/permissions";
import {
  fetchInstallationMetadata,
  listInstallationRepositories,
  userCanAccessGitHubInstallation,
} from "@/lib/github/app-client";
import { syncInstallationAndRepositories } from "@/lib/db/installations";
import { recordAuditEvent } from "@/lib/db/audit";
import { INSTALL_NONCE_COOKIE } from "@/app/api/github/install/route";

const callbackQuerySchema = z.object({
  installation_id: z.coerce.number().int().positive(),
  setup_action: z
    .enum(["install", "update", "request"])
    .optional()
    .default("install"),
  state: z.string().min(1),
});

function redirectWithStatus(origin: string, pathAndQuery: string) {
  const response = NextResponse.redirect(new URL(pathAndQuery, origin));
  response.cookies.delete(INSTALL_NONCE_COOKIE);
  return response;
}

export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl;
  const auth = await requireAuthenticatedUser();
  if (!auth) {
    return NextResponse.redirect(
      new URL("/sign-in?next=%2Fsettings", origin),
    );
  }

  const parsed = callbackQuerySchema.safeParse({
    installation_id: searchParams.get("installation_id"),
    setup_action: searchParams.get("setup_action") ?? undefined,
    state: searchParams.get("state"),
  });

  if (!parsed.success) {
    return redirectWithStatus(origin, "/settings?error=invalid_callback_params");
  }

  const cookieNonce = request.cookies.get(INSTALL_NONCE_COOKIE)?.value;
  const verifiedState = verifySignedInstallState(
    parsed.data.state,
    auth.user.id,
    cookieNonce,
  );
  if (!verifiedState) {
    return redirectWithStatus(origin, "/settings?error=invalid_install_state");
  }

  if (parsed.data.setup_action === "request") {
    return redirectWithStatus(origin, "/settings?status=install_requested");
  }

  const githubInstallationId = parsed.data.installation_id;

  try {
    // Prevent cross-tenant claiming of an installation already owned by another user.
    const admin = createSupabaseAdminClient();
    const { data: existing } = await admin
      .from("github_installations")
      .select("owner_user_id, status")
      .eq("github_installation_id", githubInstallationId)
      .maybeSingle();

    if (
      existing &&
      existing.owner_user_id !== auth.user.id &&
      existing.status !== "removed"
    ) {
      return redirectWithStatus(
        origin,
        "/settings?error=installation_already_claimed",
      );
    }

    const metadata = await fetchInstallationMetadata(githubInstallationId);

    // Verify the authenticated user actually has access to this GitHub installation.
    const {
      data: { session },
    } = await auth.supabase.auth.getSession();
    const providerToken = session?.provider_token;

    if (providerToken) {
      const hasAccess = await userCanAccessGitHubInstallation(
        providerToken,
        githubInstallationId,
      );
      if (!hasAccess) {
        return redirectWithStatus(
          origin,
          "/settings?error=ownership_unverified",
        );
      }
    } else {
      const githubLogin =
        (typeof auth.user.user_metadata?.user_name === "string"
          ? auth.user.user_metadata.user_name
          : null) ??
        (typeof auth.user.user_metadata?.preferred_username === "string"
          ? auth.user.user_metadata.preferred_username
          : null);

      const alreadyOwned = existing?.owner_user_id === auth.user.id;
      const personalMatch =
        metadata.accountType === "User" &&
        githubLogin !== null &&
        githubLogin.toLowerCase() === metadata.accountLogin.toLowerCase();

      if (!alreadyOwned && !personalMatch) {
        return redirectWithStatus(
          origin,
          "/settings?error=ownership_unverified",
        );
      }
    }

    const permCheck = evaluateLeastPrivilegePermissions(metadata.permissions);
    if (!permCheck.valid) {
      return redirectWithStatus(origin, "/settings?error=invalid_permissions");
    }

    const repos = await listInstallationRepositories(githubInstallationId);
    const synced = await syncInstallationAndRepositories(
      auth.supabase,
      auth.user.id,
      metadata,
      repos,
    );

    await recordAuditEvent({
      installationId: synced.installationId,
      actorType: "user",
      actorId: auth.user.id,
      eventType: "installation.connected",
      detailsRedacted: {
        githubInstallationId,
        accountLogin: metadata.accountLogin,
        syncedRepositoryCount: synced.syncedCount,
      },
    });

    const sep = verifiedState.returnTo.includes("?") ? "&" : "?";
    return redirectWithStatus(
      origin,
      `${verifiedState.returnTo}${sep}connected=1`,
    );
  } catch {
    return redirectWithStatus(origin, "/settings?error=installation_sync_failed");
  }
}
