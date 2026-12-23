"use client";

import { ErrorState } from "@/components/ui/error-state";

export default function GlobalError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="py-10">
      <ErrorState
        title="Something went wrong"
        message="AegisSpec encountered an unexpected error while loading this view. No sensitive details were exposed."
        onRetry={reset}
      />
    </div>
  );
}
