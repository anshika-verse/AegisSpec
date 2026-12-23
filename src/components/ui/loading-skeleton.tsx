export function LoadingSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div
      className="space-y-3 rounded-xl border border-slate-200 bg-white p-5"
      aria-busy="true"
      aria-label="Loading content"
    >
      <div className="h-4 w-40 animate-pulse rounded bg-slate-200" />
      <div className="space-y-2.5 pt-2">
        {Array.from({ length: rows }).map((_, index) => (
          <div
            key={index}
            className="grid grid-cols-1 gap-3 rounded-lg border border-slate-100 p-3 sm:grid-cols-4"
          >
            <div className="h-4 animate-pulse rounded bg-slate-200" />
            <div className="h-4 animate-pulse rounded bg-slate-100" />
            <div className="h-4 animate-pulse rounded bg-slate-200" />
            <div className="h-4 w-20 animate-pulse rounded bg-slate-100" />
          </div>
        ))}
      </div>
    </div>
  );
}
