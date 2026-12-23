import { ShieldCheck, AlertCircle } from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { GitHubSignInButton } from "@/components/auth/github-signin-button";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { sanitizeRedirectPath } from "@/lib/auth/redirect";

const ERROR_MESSAGES: Record<string, string> = {
  missing_code: "GitHub did not return an authorization code.",
  auth_unconfigured:
    "Supabase authentication environment variables are not configured yet.",
  oauth_exchange_failed:
    "Could not complete GitHub sign-in. Please verify your OAuth callback configuration.",
};

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; error?: string }>;
}) {
  const resolved = await searchParams;
  const configured = isSupabaseConfigured();
  const nextPath = sanitizeRedirectPath(resolved.next, "/");
  const errorText = resolved.error
    ? (ERROR_MESSAGES[resolved.error] ?? "Sign-in could not be completed.")
    : null;

  return (
    <div className="mx-auto max-w-lg space-y-6 py-4">
      <PageHeader
        title="Sign in to AegisSpec"
        description="Evidence-backed security and compliance reviews for every pull request."
      />

      <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-teal-700 text-white">
            <ShieldCheck className="h-5 w-5" aria-hidden="true" />
          </span>
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              GitHub authentication
            </h2>
            <p className="text-xs text-slate-600">
              Sign in with your GitHub account to access protected reviews.
            </p>
          </div>
        </div>

        {errorText ? (
          <div
            role="alert"
            className="mt-4 flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800"
          >
            <AlertCircle
              className="mt-0.5 h-4 w-4 shrink-0"
              aria-hidden="true"
            />
            <span>{errorText}</span>
          </div>
        ) : null}

        <div className="mt-5 rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs leading-relaxed text-slate-700">
          <p className="font-semibold text-slate-900">
            Requested permissions &amp; scope
          </p>
          <ul className="mt-2 list-disc space-y-1 pl-4">
            <li>
              OAuth identity scopes dashboard access strictly to your own
              installations and pull request reviews.
            </li>
            <li>
              Repository access is granted separately via the AegisSpec GitHub
              App (Metadata: read, Pull requests: read, Checks: write).
            </li>
            <li>No repository contents write access in the MVP.</li>
          </ul>
        </div>

        <div className="mt-5">
          <GitHubSignInButton configured={configured} nextPath={nextPath} />
        </div>
      </div>
    </div>
  );
}
