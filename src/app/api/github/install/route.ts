import { NextResponse, type NextRequest } from "next/server";
import { requireAuthenticatedUser } from "@/lib/supabase/server";
import { getGitHubAppConfig } from "@/lib/github/app-client";
import { createSignedInstallState } from "@/lib/github/install-state";
import { sanitizeRedirectPath } from "@/lib/auth/redirect";
import { apiError } from "@/lib/api/response";

export const INSTALL_NONCE_COOKIE = "aegis_gh_install_nonce";

export async function GET(request: NextRequest) {
  const auth = await requireAuthenticatedUser();
  if (!auth) {
    return apiError("UNAUTHORIZED", "Authentication required.", 401);
  }

  const returnTo = sanitizeRedirectPath(
    request.nextUrl.searchParams.get("returnTo"),
    "/settings",
  );

  const config = getGitHubAppConfig();
  if (!config || !config.slug) {
    return NextResponse.redirect(
      new URL("/settings?error=github_app_unconfigured", request.nextUrl.origin),
    );
  }

  let stateBundle: { token: string; nonce: string };
  try {
    stateBundle = createSignedInstallState(auth.user.id, returnTo);
  } catch {
    return NextResponse.redirect(
      new URL("/settings?error=auth_secret_missing", request.nextUrl.origin),
    );
  }

  const installUrl = `https://github.com/apps/${encodeURIComponent(config.slug)}/installations/new?state=${encodeURIComponent(stateBundle.token)}`;
  const response = NextResponse.redirect(installUrl);

  response.cookies.set(INSTALL_NONCE_COOKIE, stateBundle.nonce, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/api/github",
    maxAge: 600,
  });

  return response;
}
