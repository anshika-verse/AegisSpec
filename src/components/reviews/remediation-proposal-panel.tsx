"use client";

import { useState } from "react";
import { Copy, Check, Info, AlertTriangle } from "lucide-react";
import type { RemediationProposalResult } from "@/lib/analysis/remediation-proposal";

export function RemediationProposalPanel({
  proposal,
}: {
  proposal: RemediationProposalResult;
}) {
  const [copied, setCopied] = useState(false);

  if (!proposal.supported) {
    return (
      <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
        {proposal.reason}
      </div>
    );
  }

  async function handleCopy() {
    if (!proposal.supported) return;
    try {
      await navigator.clipboard.writeText(proposal.afterSnippet);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="space-y-4 rounded-xl border border-amber-200 bg-amber-50/40 p-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-900">
            <AlertTriangle className="h-3 w-3" aria-hidden="true" />
            Suggestion only · Requires human review
          </span>
          <span className="text-xs font-medium text-slate-600">
            Cannot be applied automatically
          </span>
        </div>

        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex w-fit items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50"
        >
          {copied ? (
            <>
              <Check className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
              Copied snippet
            </>
          ) : (
            <>
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              Copy suggested snippet
            </>
          )}
        </button>
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <div className="overflow-hidden rounded-lg border border-rose-200 bg-white">
          <div className="border-b border-rose-100 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-900">
            Before (redacted)
          </div>
          <pre className="overflow-x-auto p-3 font-mono text-xs text-slate-800">
            <code>{proposal.beforeSnippet}</code>
          </pre>
        </div>

        <div className="overflow-hidden rounded-lg border border-emerald-200 bg-white">
          <div className="border-b border-emerald-100 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-900">
            After (suggested proposal)
          </div>
          <pre className="overflow-x-auto p-3 font-mono text-xs text-slate-800">
            <code>{proposal.afterSnippet}</code>
          </pre>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 text-xs text-slate-700 md:grid-cols-2">
        <div>
          <p className="flex items-center gap-1 font-semibold text-slate-900">
            <Info className="h-3.5 w-3.5 text-slate-600" aria-hidden="true" />
            Limitations
          </p>
          <ul className="mt-1.5 list-disc space-y-1 pl-4">
            {proposal.limitations.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>

        <div>
          <p className="font-semibold text-slate-900">Tests to run</p>
          <ul className="mt-1.5 list-disc space-y-1 pl-4">
            {proposal.testsToRun.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
