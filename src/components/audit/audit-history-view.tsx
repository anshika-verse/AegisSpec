"use client";

import { useState } from "react";
import { History } from "lucide-react";
import type { AuditEventView } from "@/lib/db/findings";
import type { ConnectedRepositoryItem } from "@/lib/db/installations";
import { AuditTimeline } from "@/components/audit/audit-timeline";
import { EmptyState } from "@/components/ui/empty-state";

interface AuditHistoryViewProps {
  events: AuditEventView[];
  repositories: ConnectedRepositoryItem[];
}

export function AuditHistoryView({
  events,
  repositories,
}: AuditHistoryViewProps) {
  const [repoFilter, setRepoFilter] = useState("all");
  const [eventTypeFilter, setEventTypeFilter] = useState("all");

  const distinctEventTypes = Array.from(
    new Set(events.map((e) => e.eventType)),
  ).sort();

  const filtered = events.filter((event) => {
    if (repoFilter !== "all" && event.repositoryId !== repoFilter) {
      return false;
    }
    if (eventTypeFilter !== "all" && event.eventType !== eventTypeFilter) {
      return false;
    }
    return true;
  });

  if (events.length === 0) {
    return (
      <EmptyState
        icon={History}
        title="No audit events recorded yet"
        description="Once repositories are connected and reviews or human dispositions run, every lifecycle event will appear here without raw secrets or unredacted diffs."
      />
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-slate-600">
          Showing {filtered.length} of {events.length} redacted audit events
        </p>

        <div className="flex flex-wrap items-center gap-2">
          <label className="sr-only" htmlFor="audit-repo-filter">
            Filter by repository
          </label>
          <select
            id="audit-repo-filter"
            value={repoFilter}
            onChange={(e) => setRepoFilter(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700"
          >
            <option value="all">All repositories</option>
            {repositories.map((repo) => (
              <option key={repo.id} value={repo.id}>
                {repo.fullName}
              </option>
            ))}
          </select>

          <label className="sr-only" htmlFor="audit-event-filter">
            Filter by event type
          </label>
          <select
            id="audit-event-filter"
            value={eventTypeFilter}
            onChange={(e) => setEventTypeFilter(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700"
          >
            <option value="all">All event types</option>
            {distinctEventTypes.map((type) => (
              <option key={type} value={type}>
                {type}
              </option>
            ))}
          </select>
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={History}
          title="No matching audit events"
          description="Adjust the repository or event-type filter above to inspect other audit entries."
        />
      ) : (
        <AuditTimeline events={filtered} />
      )}
    </div>
  );
}
