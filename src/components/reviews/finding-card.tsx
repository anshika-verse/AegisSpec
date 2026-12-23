"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronDown, ChevronUp, ExternalLink } from "lucide-react";
import type { FindingWithCitationsItem } from "@/app/api/reviews/[reviewId]/findings/route";
import type { Disposition, Severity } from "@/lib/types/domain";
import { SeverityBadge } from "@/components/ui/severity-badge";
import { ConfidenceBadge } from "@/components/ui/confidence-badge";
import { EvidencePanel } from "@/components/reviews/evidence-panel";
import { PolicyCitation } from "@/components/reviews/policy-citation";
import { DispositionControls } from "@/components/reviews/disposition-controls";
import { RemediationProposalPanel } from "@/components/reviews/remediation-proposal-panel";
import { buildRemediationProposal } from "@/lib/analysis/remediation-proposal";

interface FindingCardProps {
  finding: FindingWithCitationsItem;
  repositoryFullName: string;
  githubPrNumber: number;
}

export function FindingCard({
  finding,
  repositoryFullName,
  githubPrNumber,
}: FindingCardProps) {
  const [expanded, setExpanded] = useState(false);
  const [disposition, setDisposition] = useState<Disposition>(
    finding.disposition as Disposition,
  );

  const locationText = finding.filePath
    ? finding.startLine
      ? `${finding.filePath}:${finding.startLine}`
      : finding.filePath
    : "File-level";

  const githubPrUrl = `https://github.com/${repositoryFullName}/pull/${githubPrNumber}/files`;

  return (
    <article className="rounded-xl border border-slate-200 bg-white shadow-xs">
      <div className="p-4 sm:p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <SeverityBadge severity={finding.severity as Severity} />
              <span className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-xs text-slate-700">
                {locationText}
              </span>
              <span
                className={`rounded-md border px-2 py-0.5 text-xs font-medium capitalize ${
                  finding.verificationStatus === "verified"
                    ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                    : "border-amber-200 bg-amber-50 text-amber-800"
                }`}
              >
                {finding.verificationStatus === "uncertain"
                  ? "Needs human review"
                  : finding.verificationStatus}
              </span>
              <ConfidenceBadge score={finding.confidence} />
            </div>

            <h3 className="text-base font-semibold text-slate-900">
              <Link
                href={`/reviews/${finding.reviewId}/findings/${finding.id}`}
                className="hover:text-teal-800 hover:underline"
              >
                {finding.title}
              </Link>
            </h3>
            <p className="text-sm text-slate-600">{finding.description}</p>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <span className="rounded-full border border-slate-200 bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-800 capitalize">
              {disposition.replace("_", " ")}
            </span>
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              aria-expanded={expanded}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              {expanded ? (
                <>
                  Hide details
                  <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                </>
              ) : (
                <>
                  Inspect evidence
                  <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                </>
              )}
            </button>
          </div>
        </div>

        {expanded ? (
          <div className="mt-5 space-y-4 border-t border-slate-200 pt-4">
            <EvidencePanel
              filePath={finding.filePath}
              startLine={finding.startLine}
              endLine={finding.endLine}
              evidenceRedacted={finding.evidenceRedacted}
            />

            <div>
              <h4 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-slate-600">
                Policy source &amp; citation
              </h4>
              <PolicyCitation citations={finding.citations} />
            </div>

            {finding.reasoningSummary ? (
              <div>
                <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                  Why it matters
                </h4>
                <p className="mt-1 text-sm text-slate-700">
                  {finding.reasoningSummary}
                </p>
              </div>
            ) : null}

            {finding.remediation ? (
              <div>
                <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                  Suggested remediation
                </h4>
                <p className="mt-1 text-sm text-slate-700">
                  {finding.remediation}
                </p>
              </div>
            ) : null}

            {finding.category === "secret_hygiene" ? (
              <RemediationProposalPanel
                proposal={buildRemediationProposal({
                  category: finding.category,
                  filePath: finding.filePath,
                  startLine: finding.startLine,
                  endLine: finding.endLine,
                  evidenceRedacted: finding.evidenceRedacted,
                })}
              />
            ) : null}

            <DispositionControls
              findingId={finding.id}
              currentDisposition={disposition}
              onUpdated={setDisposition}
            />

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <Link
                href={`/reviews/${finding.reviewId}/findings/${finding.id}`}
                className="font-medium text-teal-800 hover:underline"
              >
                Open full finding detail &amp; audit trail
              </Link>
              <a
                href={githubPrUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-medium text-slate-700 hover:text-slate-900 hover:underline"
              >
                Open in GitHub
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
            </div>
          </div>
        ) : null}
      </div>
    </article>
  );
}
