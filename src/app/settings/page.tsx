import Link from "next/link";
import { redirect } from "next/navigation";
import { CheckCircle2, Circle, AlertCircle } from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { ErrorState } from "@/components/ui/error-state";
import { RepositoriesPanel } from "@/components/settings/repositories-panel";
import { getDependencyHealth } from "@/lib/env";
import { getGitHubAppConfig } from "@/lib/github/app-client";
import { listConnectedRepositoriesForUser } from "@/lib/db/installations";
import { requireAuthenticatedUser } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const CALLBACK_MESSAGES: Record<string, string> = {
  github_app_unconfigured:
    "Configure GITHUB_APP_ID, GITHUB_APP_SLUG, and GITHUB_APP_PRIVATE_KEY before installing.",
  auth_secret_missing:
    "Configure AUTH_SECRET (at least 16 characters) to sign GitHub installation state.",
  invalid_callback_params:
    "GitHub did not return valid installation callback parameters.",
  invalid_install_state:
    "Installation state verification failed or expired. Please restart installation from Settings.",
  installation_already_claimed:
    "This GitHub installation is already connected to another AegisSpec account.",
  ownership_unverified:
    "Could not verify ownership of this GitHub installation for your signed-in account.",
  invalid_permissions:
    "GitHub App permissions must include metadata:read, pull_requests:read, checks:write, and no contents:write.",
  installation_sync_failed:
    "Could not fetch installation repositories from GitHub. Verify App credentials and retry.",
};

export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ connected?: string; error?: string; status?: string }>;
}) {
  const auth = await requireAuthenticatedUser();
  if (!auth) {
    redirect("/sign-in?next=%2Fsettings");
  }

  const resolved = await searchParams;
  const health = getDependencyHealth();
  const appConfig = getGitHubAppConfig();

  let repoData = null;
  let loadError = false;
  try {
    repoData = await listConnectedRepositoriesForUser(
      auth.supabase,
      auth.user.id,
    );
  } catch {
    loadError = true;
  }

  const checklist = [
    {
      label: "Supabase Postgres & pgvector configured",
      done: health.database === "configured",
      detail: "Configured in Milestone 2 via .env.local",
    },
    {
      label: "GitHub App credentials & webhook secret configured",
      done: health.githubApp === "configured",
      detail: "Configured in Milestone 3/4 via .env.local",
    },
    {
      label: "AI & embedding provider configured",
      done: health.aiProvider === "configured",
      detail: "Configured in Milestone 6/7 via .env.local",
    },
  ];

  const errorBanner = resolved.error
    ? (CALLBACK_MESSAGES[resolved.error] ??
      "GitHub App connection could not be completed.")
    : null;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Integrations & Setup"
        description="Least-privilege GitHub App connection status and environment readiness."
      />

      {resolved.connected === "1" ? (
        <div
          role="status"
          className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900"
        >
          GitHub App installation connected and accessible repositories synced.
        </div>
      ) : null}

      {resolved.status === "install_requested" ? (
        <div
          role="status"
          className="rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-900"
        >
          Installation approval was requested from your GitHub organization
          administrator.
        </div>
      ) : null}

      {errorBanner ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
        >
          <AlertCircle
            className="mt-0.5 h-4 w-4 shrink-0"
            aria-hidden="true"
          />
          <span>{errorBanner}</span>
        </div>
      ) : null}

      {loadError || !repoData ? (
        <ErrorState
          title="Unable to load connected repositories"
          message="Verify that Supabase migrations are applied and your session is active."
        />
      ) : (
        <RepositoriesPanel
          githubAppConfigured={appConfig !== null}
          githubAppSlugSet={Boolean(appConfig?.slug)}
          installations={repoData.installations}
          initialRepositories={repoData.repositories}
        />
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <h2 className="text-base font-semibold text-slate-900">
            Environment readiness
          </h2>
          <p className="mt-1 text-xs text-slate-600">
            Status reflects presence of server-side environment variables
            without exposing values.
          </p>
          <ul className="mt-4 space-y-3">
            {checklist.map((item) => (
              <li
                key={item.label}
                className="flex items-start gap-3 rounded-lg border border-slate-100 bg-slate-50/70 p-3"
              >
                {item.done ? (
                  <CheckCircle2
                    className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700"
                    aria-hidden="true"
                  />
                ) : (
                  <Circle
                    className="mt-0.5 h-4 w-4 shrink-0 text-slate-400"
                    aria-hidden="true"
                  />
                )}
                <div>
                  <p className="text-sm font-medium text-slate-900">
                    {item.label}
                  </p>
                  <p className="text-xs text-slate-600">{item.detail}</p>
                </div>
              </li>
            ))}
          </ul>
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <h2 className="text-base font-semibold text-slate-900">
            Least-privilege GitHub App permissions
          </h2>
          <p className="mt-1 text-xs text-slate-600">
            AegisSpec requests minimal permissions and never writes commits or
            merges pull requests in the MVP.
          </p>
          <dl className="mt-4 space-y-2.5 text-sm">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <dt className="font-medium text-slate-700">Metadata</dt>
              <dd className="rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
                Read-only
              </dd>
            </div>
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <dt className="font-medium text-slate-700">Pull requests</dt>
              <dd className="rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
                Read-only
              </dd>
            </div>
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <dt className="font-medium text-slate-700">Checks</dt>
              <dd className="rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
                Read &amp; write
              </dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="font-medium text-slate-700">Contents</dt>
              <dd className="rounded bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-800">
                No write access
              </dd>
            </div>
          </dl>
          <div className="mt-5">
            <Link
              href="/sign-in"
              className="inline-flex items-center rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50"
            >
              Account sign-in status
            </Link>
          </div>
        </section>
      </div>
    </div>
  );
}
