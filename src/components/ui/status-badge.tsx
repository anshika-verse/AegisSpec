import {
  CheckCircle2,
  Clock,
  Loader2,
  XCircle,
  Ban,
} from "lucide-react";
import type { ReviewStatus } from "@/lib/types/domain";

const STATUS_CONFIG: Record<
  ReviewStatus,
  { label: string; className: string; icon: typeof Clock; spin?: boolean }
> = {
  queued: {
    label: "Queued",
    className: "border-slate-200 bg-slate-100 text-slate-700",
    icon: Clock,
  },
  analyzing: {
    label: "Analyzing",
    className: "border-sky-200 bg-sky-50 text-sky-800",
    icon: Loader2,
    spin: true,
  },
  completed: {
    label: "Completed",
    className: "border-emerald-200 bg-emerald-50 text-emerald-800",
    icon: CheckCircle2,
  },
  failed: {
    label: "Failed",
    className: "border-rose-200 bg-rose-50 text-rose-800",
    icon: XCircle,
  },
  cancelled: {
    label: "Cancelled",
    className: "border-slate-200 bg-slate-100 text-slate-600",
    icon: Ban,
  },
};

export function StatusBadge({ status }: { status: ReviewStatus }) {
  const cfg = STATUS_CONFIG[status];
  const Icon = cfg.icon;

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${cfg.className}`}
    >
      <Icon
        className={`h-3.5 w-3.5 ${cfg.spin ? "animate-spin" : ""}`}
        aria-hidden="true"
      />
      <span>{cfg.label}</span>
    </span>
  );
}
