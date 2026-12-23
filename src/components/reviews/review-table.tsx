import Link from "next/link";
import { GitPullRequest, ArrowRight } from "lucide-react";
import type { ReviewListItem } from "@/lib/types/domain";
import { StatusBadge } from "@/components/ui/status-badge";
import { SeverityBadge } from "@/components/ui/severity-badge";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { LoadingSkeleton } from "@/components/ui/loading-skeleton";

interface ReviewTableProps {
  reviews: ReviewListItem[];
  state?: "populated" | "loading" | "error" | "empty";
  errorMessage?: string;
  onRetry?: () => void;
}

export function ReviewTable({
  reviews,
  state,
  errorMessage = "Could not retrieve pull request reviews. Please try again.",
  onRetry,
}: ReviewTableProps) {
  const effectiveState =
    state ?? (reviews.length === 0 ? "empty" : "populated");

  if (effectiveState === "loading") {
    return <LoadingSkeleton rows={4} />;
  }

  if (effectiveState === "error") {
    return <ErrorState message={errorMessage} onRetry={onRetry} />;
  }

  if (effectiveState === "empty" || reviews.length === 0) {
    return (
      <EmptyState
        icon={GitPullRequest}
        title="No pull request reviews yet"
        description="Connect a dedicated test repository with the AegisSpec GitHub App to begin reviewing pull requests automatically."
        action={
          <Link
            href="/settings"
            className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white transition hover:bg-teal-800"
          >
            Connect a repository
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        }
      />
    );
  }

  return (
    <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
      {/* Desktop table */}
      <div className="hidden md:block">
        <table className="w-full border-collapse text-left text-sm">
          <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-600">
            <tr>
              <th scope="col" className="px-4 py-3">
                Pull Request
              </th>
              <th scope="col" className="px-4 py-3">
                Repository
              </th>
              <th scope="col" className="px-4 py-3">
                Status
              </th>
              <th scope="col" className="px-4 py-3">
                Findings
              </th>
              <th scope="col" className="px-4 py-3">
                Highest Severity
              </th>
              <th scope="col" className="px-4 py-3">
                Updated
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {reviews.map((review) => (
              <tr key={review.id} className="hover:bg-slate-50/70">
                <td className="px-4 py-3.5">
                  <Link
                    href={`/reviews/${review.id}`}
                    className="font-medium text-slate-900 hover:text-teal-700 hover:underline"
                  >
                    #{review.githubPrNumber} {review.title}
                  </Link>
                  <div className="mt-0.5 font-mono text-xs text-slate-500">
                    {review.branchName} · {review.headSha.slice(0, 7)}
                  </div>
                </td>
                <td className="px-4 py-3.5 text-slate-700">
                  {review.repositoryFullName}
                </td>
                <td className="px-4 py-3.5">
                  <StatusBadge status={review.status} />
                </td>
                <td className="px-4 py-3.5 text-slate-700">
                  {review.openFindingsCount} open / {review.findingsCount} total
                </td>
                <td className="px-4 py-3.5">
                  {review.highestSeverity ? (
                    <SeverityBadge severity={review.highestSeverity} />
                  ) : (
                    <span className="text-xs text-slate-500">None</span>
                  )}
                </td>
                <td className="px-4 py-3.5 text-xs text-slate-500">
                  {review.updatedAt}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Mobile card list (avoids horizontal overflow) */}
      <ul className="divide-y divide-slate-200 md:hidden">
        {reviews.map((review) => (
          <li key={review.id} className="p-4">
            <div className="flex items-start justify-between gap-2">
              <Link
                href={`/reviews/${review.id}`}
                className="text-sm font-semibold text-slate-900 hover:text-teal-700"
              >
                #{review.githubPrNumber} {review.title}
              </Link>
              <StatusBadge status={review.status} />
            </div>
            <p className="mt-1 text-xs text-slate-600">
              {review.repositoryFullName} · {review.branchName}
            </p>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
              <span>
                {review.openFindingsCount} open / {review.findingsCount} total
              </span>
              {review.highestSeverity ? (
                <SeverityBadge severity={review.highestSeverity} />
              ) : null}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
