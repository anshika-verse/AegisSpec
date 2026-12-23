"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, X, ShieldAlert, CheckCheck } from "lucide-react";
import type { Disposition } from "@/lib/types/domain";
import type { HumanDispositionInput } from "@/lib/db/findings";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";

const DISPOSITION_OPTIONS: Array<{
  value: HumanDispositionInput;
  label: string;
  description: string;
  icon: typeof Check;
}> = [
  {
    value: "valid",
    label: "Valid",
    description: "Confirm this finding reflects a real control gap.",
    icon: Check,
  },
  {
    value: "false_positive",
    label: "False positive",
    description: "Mark as non-issue or inapplicable to this code.",
    icon: X,
  },
  {
    value: "accepted_risk",
    label: "Accept risk",
    description: "Acknowledge the risk intentionally with a brief rationale.",
    icon: ShieldAlert,
  },
  {
    value: "resolved",
    label: "Mark resolved",
    description: "Record that the issue has been remediated.",
    icon: CheckCheck,
  },
];

interface DispositionControlsProps {
  findingId: string;
  currentDisposition: Disposition;
  onUpdated?: (nextDisposition: Disposition) => void;
}

export function DispositionControls({
  findingId,
  currentDisposition,
  onUpdated,
}: DispositionControlsProps) {
  const router = useRouter();
  const [disposition, setDisposition] =
    useState<Disposition>(currentDisposition);
  const [rationale, setRationale] = useState("");
  const [pendingAction, setPendingAction] =
    useState<HumanDispositionInput | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const pendingMeta = DISPOSITION_OPTIONS.find(
    (opt) => opt.value === pendingAction,
  );

  async function submitDisposition() {
    if (!pendingAction || submitting) return;
    const chosen = pendingAction;
    setPendingAction(null);
    setSubmitting(true);
    setStatusMsg(null);
    setErrorMsg(null);

    try {
      const res = await fetch(`/api/findings/${findingId}/disposition`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          disposition: chosen,
          rationale: rationale.trim() || undefined,
        }),
      });

      if (!res.ok) {
        setErrorMsg("Could not save disposition. Please try again.");
        return;
      }

      setDisposition(chosen);
      setStatusMsg(`Disposition updated to "${chosen.replace("_", " ")}".`);
      onUpdated?.(chosen);
      router.refresh();
    } catch {
      setErrorMsg("Network error while saving disposition.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-semibold text-slate-900">
          Human disposition
        </span>
        <span className="rounded-full border border-slate-300 bg-white px-2.5 py-0.5 text-xs font-medium text-slate-800 capitalize">
          Current: {disposition.replace("_", " ")}
        </span>
      </div>

      <div>
        <label
          htmlFor={`rationale-${findingId}`}
          className="block text-xs font-medium text-slate-700"
        >
          Reviewer rationale (optional, recommended for Accept risk / False
          positive)
        </label>
        <textarea
          id={`rationale-${findingId}`}
          value={rationale}
          onChange={(event) => setRationale(event.target.value)}
          maxLength={1000}
          rows={2}
          placeholder="Add context for the audit trail (never include raw secrets)..."
          className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400"
        />
      </div>

      <div className="flex flex-wrap gap-2">
        {DISPOSITION_OPTIONS.map((option) => {
          const Icon = option.icon;
          const isCurrent = disposition === option.value;
          return (
            <button
              key={option.value}
              type="button"
              disabled={submitting}
              onClick={() => setPendingAction(option.value)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                isCurrent
                  ? "border-teal-700 bg-teal-700 text-white"
                  : "border-slate-300 bg-white text-slate-800 hover:bg-slate-100"
              } disabled:opacity-60`}
            >
              <Icon className="h-3.5 w-3.5" aria-hidden="true" />
              {option.label}
            </button>
          );
        })}
      </div>

      {statusMsg ? (
        <p role="status" className="text-xs text-emerald-800">
          {statusMsg}
        </p>
      ) : null}
      {errorMsg ? (
        <p role="alert" className="text-xs text-rose-700">
          {errorMsg}
        </p>
      ) : null}

      <ConfirmDialog
        open={pendingAction !== null}
        title={
          pendingMeta
            ? `Record "${pendingMeta.label}" disposition?`
            : "Confirm disposition"
        }
        description={
          pendingMeta
            ? `${pendingMeta.description} This change is recorded in the immutable audit trail.`
            : ""
        }
        confirmLabel={pendingMeta ? `Save ${pendingMeta.label}` : "Save"}
        onConfirm={submitDisposition}
        onCancel={() => setPendingAction(null)}
      />
    </div>
  );
}
