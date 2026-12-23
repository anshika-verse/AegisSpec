import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, ExternalLink } from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { StatusBadge } from "@/components/ui/status-badge";
import { RetryReviewButton } from "@/components/reviews/retry-review-button";
import { ReviewDetailFindings } from "@/components/reviews/review-detail-findings";
import { AuditTimeline } from "@/components/audit/audit-timeline";
import { requireAuthenticatedUser } from "@/lib/supabase/server";
import { getReviewByIdForUser } from "@/lib/db/queries";
import { listFindingsForReview } from "@/app/api/reviews/[reviewId]/findings/route";
import { listAuditEventsForUser } from "@/lib/db/findings";

export const dynamic = "force-dynamic";

export default async function ReviewDetailPage({
  params,
}: {
  params: Promise<{ reviewId: string }>;
}) {
  const { reviewId } = await params;
  const auth = await requireAuthenticatedUser();
  if (!auth) {
    redirect(`/sign-in?next=${encodeURIComponent(`/reviews/${reviewId}`)}`);
  }

  const review = await getReviewByIdForUser(
    auth.supabase,
    auth.user.id,
    reviewId,
  );
  if (!review) {
    notFound();
  }

  const [findings, auditEvents] = await Promise.all([
    listFindingsForReview(auth.supabase, review.id, 100, 0),
    listAuditEventsForUser(auth.supabase, auth.user.id, {
      reviewId: review.id,
      limit: 25,
    }),
  ]);

  const githubPrUrl = `https://github.com/${review.repositoryFullName}/pull/${review.githubPrNumber}`;

  return (
    <div className="space-y-6">
      <div>
        <Link
          href="/reviews"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          Back to PR reviews
        </Link>
      </div>

      <PageHeader
        title={`#${review.githubPrNumber} ${review.title ?? "Pull request review"}`}
        description={`${review.repositoryFullName} · commit ${review.headSha.slice(0, 7)}${review.authorLogin ? ` · author @${review.authorLogin}` : ""}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={review.status} />
            {review.status === "failed" || review.status === "cancelled" ? (
              <RetryReviewButton reviewId={review.id} />
            ) : null}
            <a
              href={githubPrUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50"
            >
              Open PR in GitHub
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          </div>
        }
      />

      {review.status === "failed" && review.errorMessageSafe ? (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800"
        >
          <strong>Review failed:</strong> {review.errorMessageSafe}
        </div>
      ) : null}

      <div className="rounded-xl border border-slate-200 bg-white p-4 text-xs text-slate-700">
        <span>
          Policy pack:{" "}
          <strong>{review.policyPackVersion ?? "v1.0.0"}</strong>
        </span>{" "}
        ·{" "}
        <span>
          AegisSpec is an assistive review tool; findings represent potential
          control gaps requiring human review.
        </span>
      </div>

      <ReviewDetailFindings
        findings={findings}
        repositoryFullName={review.repositoryFullName}
        githubPrNumber={review.githubPrNumber}
      />

      {auditEvents.length > 0 ? (
        <section aria-labelledby="review-audit-heading" className="space-y-3 pt-2">
          <h2
            id="review-audit-heading"
            className="text-base font-semibold text-slate-900"
          >
            Review audit trail
          </h2>
          <AuditTimeline events={auditEvents} />
        </section>
      ) : null}
    </div>
  );
}
