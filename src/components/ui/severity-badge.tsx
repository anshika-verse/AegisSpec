import {
  AlertOctagon,
  AlertTriangle,
  Info,
  ShieldAlert,
} from "lucide-react";
import type { Severity } from "@/lib/types/domain";

const SEVERITY_CONFIG: Record<
  Severity,
  { label: string; className: string; icon: typeof Info }
> = {
  critical: {
    label: "Critical",
    className: "border-red-300 bg-red-50 text-red-900",
    icon: AlertOctagon,
  },
  high: {
    label: "High",
    className: "border-rose-200 bg-rose-50 text-rose-800",
    icon: ShieldAlert,
  },
  medium: {
    label: "Medium",
    className: "border-amber-200 bg-amber-50 text-amber-800",
    icon: AlertTriangle,
  },
  low: {
    label: "Low",
    className: "border-slate-200 bg-amber-50/40 text-slate-700",
    icon: AlertTriangle,
  },
  info: {
    label: "Info",
    className: "border-slate-200 bg-slate-100 text-slate-700",
    icon: Info,
  },
};

export function SeverityBadge({ severity }: { severity: Severity }) {
  const cfg = SEVERITY_CONFIG[severity];
  const Icon = cfg.icon;

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs font-medium ${cfg.className}`}
    >
      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
      <span>{cfg.label}</span>
    </span>
  );
}
