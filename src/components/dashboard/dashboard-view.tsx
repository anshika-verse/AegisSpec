"use client";

import { useState } from "react";
import Link from "next/link";
import {
  FolderGit2,
  GitPullRequest,
  ShieldAlert,
  UserCheck,
  Lock,
  Globe,
} from "lucide-react";
import type { DashboardMetrics, ReviewListItem } from "@/lib/types/domain";
import type { ConnectedRepositoryItem } from "@/lib/db/installations";
import { MetricCard } from "@/components/ui/metric-card";
import { ReviewTable } from "@/components/reviews/review-table";

interface DashboardViewProps {
  metrics: DashboardMetrics;
  initialReviews: ReviewListItem[];
  connectedRepositories?: ConnectedRepositoryItem[];
}

type PreviewState = "empty" | "loading" | "error";

export function DashboardView({
  metrics,
  initialReviews,
  connectedRepositories = [],
}: DashboardViewProps) {
  const [viewState, setViewState] = useState<PreviewState>("empty");
  const [repositoryFilter, setRepositoryFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [severityFilter, setSeverityFilter] = useState<string>("all");

  const filteredReviews = initialReviews.filter((review) => {
    if (
      repositoryFilter !== "all" &&
      review.repositoryId !== repositoryFilter
    ) {
      return false;
    }
    if (statusFilter !== "all" && review.status !== statusFilter) return false;
    if (severityFilter !== "all" && review.highestSeverity !== severityFilter) {
      return false;
    }
    return true;
  });

  const tableState =
    viewState === "loading"
      ? "loading"
      : viewState === "error"
        ? "error"
        : filteredReviews.length === 0
          ? "empty"
          : "populated";

  return (
    <div className="space-y-6">
      <section
        aria-label="Workspace summary metrics"
        className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"
      >
        <MetricCard
          label="Repositories connected"
          value={metrics.repositoriesConnected}
          hint="Connect a dedicated test repo in Milestone 3"
          icon={FolderGit2}
        />
        <MetricCard
          label="PRs reviewed"
          value={metrics.prsReviewed}
          hint="Triggered automatically by PR webhooks"
          icon={GitPullRequest}
        />
        <MetricCard
          label="Open findings"
          value={metrics.openFindings}
          hint="Potential control gaps with code evidence"
          icon={ShieldAlert}
        />
        <MetricCard
          label="Awaiting human review"
          value={metrics.findingsAwaitingReview}
          hint="Findings requiring explicit human disposition"
          icon={UserCheck}
        />
      </section>

      {connectedRepositories.length > 0 ? (
        <section
          aria-labelledby="dashboard-connected-repos"
          className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs"
        >
          <div className="flex items-center justify-between gap-2">
            <h2
              id="dashboard-connected-repos"
              className="text-sm font-semibold text-slate-900"
            >
              Connected repositories
            </h2>
            <Link
              href="/settings"
              className="text-xs font-medium text-teal-800 hover:underline"
            >
              Manage integrations
            </Link>
          </div>
          <ul className="mt-3 flex flex-wrap gap-2">
            {connectedRepositories.map((repo) => (
              <li
                key={repo.id}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-800"
              >
                {repo.isPrivate ? (
                  <Lock className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                ) : (
                  <Globe className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                )}
                <span>{repo.fullName}</span>
                <span className="text-slate-500">
                  ({repo.defaultBranch ?? "main"})
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section aria-labelledby="recent-reviews-heading" className="space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2
              id="recent-reviews-heading"
              className="text-base font-semibold text-slate-900"
            >
              Recent PR reviews
            </h2>
            <p className="text-xs text-slate-600">
              Evidence-backed pull request checks and human review status.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {connectedRepositories.length > 0 ? (
              <>
                <label className="sr-only" htmlFor="dashboard-repo-filter">
                  Filter by repository
                </label>
                <select
                  id="dashboard-repo-filter"
                  value={repositoryFilter}
                  onChange={(event) => setRepositoryFilter(event.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700"
                >
                  <option value="all">All repositories</option>
                  {connectedRepositories.map((repo) => (
                    <option key={repo.id} value={repo.id}>
                      {repo.fullName}
                    </option>
                  ))}
                </select>
              </>
            ) : null}

            <label className="sr-only" htmlFor="dashboard-status-filter">
              Filter by review status
            </label>
            <select
              id="dashboard-status-filter"
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700"
            >
              <option value="all">All statuses</option>
              <option value="queued">Queued</option>
              <option value="analyzing">Analyzing</option>
              <option value="completed">Completed</option>
              <option value="failed">Failed</option>
            </select>

            <label className="sr-only" htmlFor="dashboard-severity-filter">
              Filter by severity
            </label>
            <select
              id="dashboard-severity-filter"
              value={severityFilter}
              onChange={(event) => setSeverityFilter(event.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700"
            >
              <option value="all">All severities</option>
              <option value="critical">Critical</option>
              <option value="high">High</option>
              <option value="medium">Medium</option>
              <option value="low">Low</option>
            </select>

            <div
              className="inline-flex rounded-lg border border-slate-300 bg-white p-0.5 text-xs"
              role="group"
              aria-label="Preview UI state"
            >
              {(["empty", "loading", "error"] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setViewState(mode)}
                  aria-pressed={viewState === mode}
                  className={`rounded-md px-2.5 py-1 font-medium capitalize transition ${
                    viewState === mode
                      ? "bg-slate-900 text-white"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {mode}
                </button>
              ))}
            </div>
          </div>
        </div>

        <ReviewTable
          reviews={filteredReviews}
          state={tableState}
          onRetry={() => setViewState("empty")}
        />
      </section>
    </div>
  );
}
