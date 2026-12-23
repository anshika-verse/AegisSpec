import { BookOpen, ExternalLink } from "lucide-react";

export interface PolicyCitationItem {
  id: string;
  controlId: string | null;
  sectionRef: string | null;
  sourceTitle: string | null;
  sourceUrl: string | null;
  versionLabel: string | null;
  quotedExcerpt: string | null;
  relevanceNote: string | null;
}

export function PolicyCitation({
  citations,
}: {
  citations: PolicyCitationItem[];
}) {
  if (citations.length === 0) {
    return (
      <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
        No applicable policy citation attached (deterministic scanner result).
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {citations.map((cit) => (
        <div
          key={cit.id}
          className="rounded-lg border border-teal-200 bg-teal-50/50 p-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <BookOpen
                className="h-3.5 w-3.5 text-teal-700"
                aria-hidden="true"
              />
              <span className="font-mono font-semibold text-slate-900">
                {cit.controlId ?? "CONTROL"}
              </span>
              {cit.sectionRef ? (
                <span className="rounded bg-white px-1.5 py-0.5 text-slate-700">
                  Section {cit.sectionRef}
                </span>
              ) : null}
              {cit.versionLabel ? (
                <span className="text-slate-600">{cit.versionLabel}</span>
              ) : null}
            </div>

            {cit.sourceUrl ? (
              <a
                href={cit.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs font-medium text-teal-800 hover:underline"
              >
                {cit.sourceTitle ?? "Policy source"}
                <ExternalLink className="h-3 w-3" aria-hidden="true" />
              </a>
            ) : (
              <span className="text-xs font-medium text-slate-700">
                {cit.sourceTitle ?? "Policy source"}
              </span>
            )}
          </div>

          {cit.quotedExcerpt ? (
            <p className="mt-2 text-xs leading-relaxed text-slate-700">
              {cit.quotedExcerpt}
            </p>
          ) : null}
        </div>
      ))}
    </div>
  );
}
