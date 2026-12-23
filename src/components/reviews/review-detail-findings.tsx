"use client";

import { useState } from "react";
import { ShieldCheck } from "lucide-react";
import type { FindingWithCitationsItem } from "@/app/api/reviews/[reviewId]/findings/route";
import { FindingCard } from "@/components/reviews/finding-card";
import { EmptyState } from "@/components/ui/empty-state";

interface ReviewDetailFindingsProps {
  findings: FindingWithCitationsItem[];
  repositoryFullName: string;
  githubPrNumber: number;
}

export function ReviewDetailFindings({
  findings,
  repositoryFullName,
  githubPrNumber,
}: ReviewDetailFindingsProps) {
  const [severityFilter, setSeverityFilter] = useState("all");
  const [verificationFilter, setVerificationFilter] = useState("all");
  const [dispositionFilter, setDispositionFilter] = useState("all");

  const filtered = findings.filter((f) => {
    if (severityFilter !== "all" && f.severity !== severityFilter) return false;
    if (
      verificationFilter !== "all" &&
      f.verificationStatus !== verificationFilter
    ) {
      return false;
    }
    if (dispositionFilter !== "all" && f.disposition !== dispositionFilter) {
      return false;
    }
    return true;
  });

  if (findings.length === 0) {
    return (
      <EmptyState
        icon={ShieldCheck}
        title="No potential control gaps flagged"
        description="This review completed with zero verified or uncertain findings in the changed code lines."
      />
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-base font-semibold text-slate-900">
          Findings ({filtered.length} of {findings.length})
        </h2>

        <div className="flex flex-wrap items-center gap-2">
          <label className="sr-only" htmlFor="finding-severity-filter">
            Filter by severity
          </label>
          <select
            id="finding-severity-filter"
            value={severityFilter}
            onChange={(e) => setSeverityFilter(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700"
          >
            <option value="all">All severities</option>
            <option value="critical">Critical</option>
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
            <option value="info">Info</option>
          </select>

          <label className="sr-only" htmlFor="finding-verification-filter">
            Filter by verification status
          </label>
          <select
            id="finding-verification-filter"
            value={verificationFilter}
            onChange={(e) => setVerificationFilter(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700"
          >
            <option value="all">All verification states</option>
            <option value="verified">Verified</option>
            <option value="uncertain">Needs human review</option>
          </select>

          <label className="sr-only" htmlFor="finding-disposition-filter">
            Filter by disposition
          </label>
          <select
            id="finding-disposition-filter"
            value={dispositionFilter}
            onChange={(e) => setDispositionFilter(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700"
          >
            <option value="all">All dispositions</option>
            <option value="open">Open</option>
            <option value="valid">Valid</option>
            <option value="false_positive">False positive</option>
            <option value="accepted_risk">Accepted risk</option>
            <option value="resolved">Resolved</option>
          </select>
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={ShieldCheck}
          title="No findings match the current filters"
          description="Adjust severity, verification, or disposition filters above to inspect other findings."
        />
      ) : (
        <div className="space-y-3">
          {filtered.map((finding) => (
            <FindingCard
              key={finding.id}
              finding={finding}
              repositoryFullName={repositoryFullName}
              githubPrNumber={githubPrNumber}
            />
          ))}
        </div>
      )}
    </div>
  );
}
