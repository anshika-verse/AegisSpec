import { getConfidenceBand, type ConfidenceBand } from "@/lib/types/domain";

const BAND_STYLES: Record<ConfidenceBand, string> = {
  high: "border-teal-200 bg-teal-50 text-teal-800",
  medium: "border-amber-200 bg-amber-50 text-amber-800",
  low: "border-slate-300 bg-slate-100 text-slate-700",
};

export function ConfidenceBadge({ score }: { score: number }) {
  const { band, label } = getConfidenceBand(score);
  return (
    <span
      className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium ${BAND_STYLES[band]}`}
      title="Initial UI triage band; not a statistical probability."
    >
      {label}
    </span>
  );
}
