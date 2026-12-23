import { FileCode2 } from "lucide-react";

interface EvidencePanelProps {
  filePath: string | null;
  startLine: number | null;
  endLine: number | null;
  evidenceRedacted: string | null;
}

export function EvidencePanel({
  filePath,
  startLine,
  endLine,
  evidenceRedacted,
}: EvidencePanelProps) {
  const locationLabel = filePath
    ? startLine
      ? endLine && endLine !== startLine
        ? `${filePath}:${startLine}-${endLine}`
        : `${filePath}:${startLine}`
      : filePath
    : "File-level evidence";

  return (
    <div className="rounded-lg border border-slate-200 bg-slate-950 text-slate-100">
      <div className="flex items-center justify-between border-b border-slate-800 px-3 py-2 text-xs text-slate-300">
        <span className="inline-flex items-center gap-1.5 font-mono">
          <FileCode2 className="h-3.5 w-3.5 text-teal-400" aria-hidden="true" />
          {locationLabel}
        </span>
        <span className="rounded bg-slate-800 px-2 py-0.5 text-[11px] text-slate-300">
          Redacted excerpt
        </span>
      </div>
      <pre className="overflow-x-auto p-3 font-mono text-xs leading-relaxed text-slate-100">
        <code>
          {evidenceRedacted ?? "No changed-line code excerpt recorded."}
        </code>
      </pre>
    </div>
  );
}
