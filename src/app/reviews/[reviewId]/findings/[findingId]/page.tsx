import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, ExternalLink } from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { SeverityBadge } from "@/components/ui/severity-badge";
import { ConfidenceBadge } from "@/components/ui/confidence-badge";
import { EvidencePanel } from "@/components/reviews/evidence-panel";
import { PolicyCitation } from "@/components/reviews/policy-citation";
import { DispositionControls } from "@/components/reviews/disposition-controls";
import { RemediationProposalPanel } from "@/components/reviews/remediation-proposal-panel";
import { AuditTimeline } from "@/components/audit/audit-timeline";
import { requireAuthenticatedUser } from "@/lib/supabase/server";
import {
  getFindingDetailForUser,
  listAuditEventsForUser,
} from "@/lib/db/findings";
import { buildRemediationProposal } from "@/lib/analysis/remediation-proposal";

export const dynamic = "force-dynamic";

export default async function FindingDetailPage({
  params,
}: {
  params: Promise<{ reviewId: string; findingId: string }>;
}) {
  const { reviewId, findingId } = await params;
  const auth = await requireAuthenticatedUser();
  if (!auth) {
    redirect(
      `/sign-in?next=${encodeURIComponent(`/reviews/${reviewId}/findings/${findingId}`)}`,
    );
  }

  const finding = await getFindingDetailForUser(
    auth.supabase,
    auth.user.id,
    findingId,
  );
  if (!finding || finding.reviewId !== reviewId) {
    notFound();
  }

  const auditEvents = await listAuditEventsForUser(
    auth.supabase,
    auth.user.id,
    {
      findingId: finding.id,
      limit: 25,
    },
  );

  const remediationProposal = buildRemediationProposal({
    category: finding.category,
    filePath: finding.filePath,
    startLine: finding.startLine,
    endLine: finding.endLine,
    evidenceRedacted: finding.evidenceRedacted,
  });

  const githubPrUrl = `https://github.com/${finding.repositoryFullName}/pull/${finding.githubPrNumber}/files`;

  return (
    <div className="space-y-6">
      <div>
        <Link
          href={`/reviews/${finding.reviewId}`}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          Back to PR #{finding.githubPrNumber} review
        </Link>
      </div>

      <PageHeader
        title={finding.title}
        description={`${finding.repositoryFullName} · PR #${finding.githubPrNumber} · ${finding.headSha.slice(0, 7)}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <SeverityBadge severity={finding.severity} />
            <ConfidenceBadge score={finding.confidence} />
            <a
              href={githubPrUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50"
            >
              Open in GitHub
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          </div>
        }
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="space-y-5 lg:col-span-2">
          <section className="space-y-2 rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
            <h2 className="text-sm font-semibold text-slate-900">
              Evidence found in changed code
            </h2>
            <p className="text-sm text-slate-600">{finding.description}</p>
            <div className="pt-2">
              <EvidencePanel
                filePath={finding.filePath}
                startLine={finding.startLine}
                endLine={finding.endLine}
                evidenceRedacted={finding.evidenceRedacted}
              />
            </div>
          </section>

          <section className="space-y-2 rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
            <h2 className="text-sm font-semibold text-slate-900">
              Policy source &amp; citation
            </h2>
            <PolicyCitation citations={finding.citations} />
          </section>

          {finding.reasoningSummary || finding.remediation ? (
            <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
              {finding.reasoningSummary ? (
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">
                    Why it matters
                  </h2>
                  <p className="mt-1 text-sm text-slate-700">
                    {finding.reasoningSummary}
                  </p>
                </div>
              ) : null}

              {finding.remediation ? (
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">
                    Suggested remediation
                  </h2>
                  <p className="mt-1 text-sm text-slate-700">
                    {finding.remediation}
                  </p>
                </div>
              ) : null}

              <div className="pt-1">
                <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-600">
                  Proposed code change (manual review only)
                </h3>
                <RemediationProposalPanel proposal={remediationProposal} />
              </div>
            </section>
          ) : null}
        </div>

        <div className="space-y-5">
          <DispositionControls
            findingId={finding.id}
            currentDisposition={finding.disposition}
          />

          <section className="space-y-3">
            <h2 className="text-sm font-semibold text-slate-900">
              Finding audit history
            </h2>
            {auditEvents.length === 0 ? (
              <p className="rounded-xl border border-slate-200 bg-white p-4 text-xs text-slate-600">
                No disposition changes recorded for this finding yet.
              </p>
            ) : (
              <AuditTimeline events={auditEvents} />
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
