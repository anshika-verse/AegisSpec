import Link from "next/link";
import { User, Cpu, GitBranch } from "lucide-react";
import type { AuditEventView } from "@/lib/db/findings";

const ACTOR_ICON = {
  user: User,
  system: Cpu,
  github: GitBranch,
} as const;

export function AuditTimeline({ events }: { events: AuditEventView[] }) {
  return (
    <ol className="space-y-3">
      {events.map((event) => {
        const Icon = ACTOR_ICON[event.actorType] ?? Cpu;
        const details =
          typeof event.detailsRedacted === "object" &&
          event.detailsRedacted !== null &&
          !Array.isArray(event.detailsRedacted)
            ? (event.detailsRedacted as Record<string, unknown>)
            : {};

        const prevState =
          typeof details.previousState === "string"
            ? details.previousState
            : null;
        const nextState =
          typeof details.newState === "string" ? details.newState : null;
        const rationale =
          typeof details.rationale === "string" ? details.rationale : null;
        const actorLabel =
          typeof details.actorLabel === "string"
            ? details.actorLabel
            : event.actorId ?? event.actorType;

        return (
          <li
            key={event.id}
            className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs"
          >
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-2.5">
                <span
                  className="flex h-7 w-7 items-center justify-center rounded-full bg-slate-100 text-slate-700"
                  aria-hidden="true"
                >
                  <Icon className="h-3.5 w-3.5" />
                </span>
                <div>
                  <p className="text-sm font-semibold text-slate-900">
                    {event.eventType}
                  </p>
                  <p className="text-xs text-slate-600">
                    Actor: <span className="font-medium">{actorLabel}</span> (
                    {event.actorType})
                  </p>
                </div>
              </div>
              <time
                dateTime={event.createdAt}
                className="text-xs text-slate-500"
              >
                {event.createdAt}
              </time>
            </div>

            {prevState && nextState ? (
              <p className="mt-2 text-xs text-slate-700">
                Disposition changed:{" "}
                <span className="rounded bg-slate-100 px-1.5 py-0.5 font-medium">
                  {prevState}
                </span>{" "}
                →{" "}
                <span className="rounded bg-teal-50 px-1.5 py-0.5 font-medium text-teal-900">
                  {nextState}
                </span>
              </p>
            ) : null}

            {rationale ? (
              <p className="mt-1.5 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-700">
                Rationale: {rationale}
              </p>
            ) : null}

            <div className="mt-2 flex flex-wrap items-center gap-3 text-xs">
              {event.reviewId ? (
                <Link
                  href={`/reviews/${event.reviewId}`}
                  className="font-medium text-teal-800 hover:underline"
                >
                  View review
                </Link>
              ) : null}
              {event.reviewId && event.findingId ? (
                <Link
                  href={`/reviews/${event.reviewId}/findings/${event.findingId}`}
                  className="font-medium text-teal-800 hover:underline"
                >
                  View finding
                </Link>
              ) : null}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
