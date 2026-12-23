"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw } from "lucide-react";

export function RetryReviewButton({ reviewId }: { reviewId: string }) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function handleRetry() {
    if (loading) return;
    setLoading(true);
    setErrorMsg(null);

    try {
      const res = await fetch(`/api/reviews/${reviewId}/retry`, {
        method: "POST",
      });
      if (!res.ok) {
        const json = (await res.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        setErrorMsg(
          json?.error?.message ?? "Could not enqueue retry. Please wait briefly.",
        );
        return;
      }
      router.refresh();
    } catch {
      setErrorMsg("Network error while retrying review.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <button
        type="button"
        onClick={handleRetry}
        disabled={loading}
        className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-medium text-white shadow-xs transition hover:bg-teal-800 disabled:opacity-60"
      >
        <RefreshCw
          className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
          aria-hidden="true"
        />
        {loading ? "Queuing retry..." : "Retry review"}
      </button>
      {errorMsg ? (
        <span role="alert" className="text-xs text-rose-700">
          {errorMsg}
        </span>
      ) : null}
    </div>
  );
}
