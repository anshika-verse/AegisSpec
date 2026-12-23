import Link from "next/link";
import { redirect } from "next/navigation";
import { ShieldCheck, ArrowRight } from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { DashboardView } from "@/components/dashboard/dashboard-view";
import { ErrorState } from "@/components/ui/error-state";
import { requireAuthenticatedUser } from "@/lib/supabase/server";
import { getDashboardDataForUser } from "@/lib/db/queries";
import { listConnectedRepositoriesForUser } from "@/lib/db/installations";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const auth = await requireAuthenticatedUser();
  if (!auth) {
    redirect("/sign-in?next=%2F");
  }

  let data = null;
  let connectedRepositories: Awaited<
    ReturnType<typeof listConnectedRepositoriesForUser>
  >["repositories"] = [];
  let loadError = false;

  try {
    const [dashboardRes, repoRes] = await Promise.all([
      getDashboardDataForUser(auth.supabase, auth.user.id),
      listConnectedRepositoriesForUser(auth.supabase, auth.user.id),
    ]);
    data = dashboardRes;
    connectedRepositories = repoRes.repositories;
  } catch (err) {
    console.error("DASHBOARD ERROR:", err);
    loadError = true;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Security & Policy Review Dashboard"
        description="Inspect changed-code evidence, verified policy citations, and human review decisions across connected pull requests."
        actions={
          <Link
            href="/settings"
            className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-3.5 py-2 text-sm font-medium text-white shadow-xs transition hover:bg-teal-800"
          >
            Setup &amp; Integrations
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        }
      />

      <div className="flex flex-col gap-3 rounded-xl border border-teal-200 bg-teal-50/70 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <ShieldCheck
            className="mt-0.5 h-5 w-5 shrink-0 text-teal-700"
            aria-hidden="true"
          />
          <div>
            <p className="text-sm font-semibold text-slate-900">
              How AegisSpec works
            </p>
            <p className="mt-0.5 text-xs leading-relaxed text-slate-700">
              Every PR review normalizes changed lines without executing PR
              code, retrieves approved policy controls, verifies candidate
              findings against real diff evidence, and routes uncertain items
              to human reviewers.
            </p>
          </div>
        </div>
        <Link
          href="/policies"
          className="shrink-0 text-xs font-semibold text-teal-800 hover:underline"
        >
          View policy scope
        </Link>
      </div>

      {loadError || !data ? (
        <ErrorState
          title="Unable to load dashboard data"
          message="Verify that Supabase migrations are applied and your session is active."
        />
      ) : (
        <DashboardView
          metrics={data.metrics}
          initialReviews={data.reviews}
          connectedRepositories={connectedRepositories}
        />
      )}
    </div>
  );
}
