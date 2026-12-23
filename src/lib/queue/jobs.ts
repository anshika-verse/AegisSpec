import "server-only";

import type { AppSupabaseClient } from "@/lib/db/queries";
import type { Database } from "@/lib/supabase/database.types";

export type AnalysisJobRow =
  Database["public"]["Tables"]["analysis_jobs"]["Row"];

export const MAX_JOB_ATTEMPTS = 3;
export const DEFAULT_LEASE_SECONDS = 300;
const BASE_BACKOFF_MS = 5_000;
const MAX_BACKOFF_MS = 60_000;

/**
 * Compute bounded exponential backoff with jitter for transient job failures.
 */
export function computeRetryDelayMs(
  attemptCount: number,
  randomFactor = Math.random(),
): number {
  const safeAttempt = Math.max(1, attemptCount);
  const exponential = Math.min(
    MAX_BACKOFF_MS,
    BASE_BACKOFF_MS * 2 ** (safeAttempt - 1),
  );
  const boundedJitter = Math.max(0, Math.min(1, randomFactor)) * 0.25 * exponential;
  return Math.round(exponential + boundedJitter);
}

/**
 * Enqueue an analysis job idempotently for a review.
 * Returns existing active job ID if already queued/running.
 */
export async function enqueueAnalysisJob(
  admin: AppSupabaseClient,
  reviewId: string,
): Promise<{ jobId: string; created: boolean }> {
  const { data: existing } = await admin
    .from("analysis_jobs")
    .select("id")
    .eq("review_id", reviewId)
    .in("status", ["queued", "running"])
    .maybeSingle();

  if (existing) {
    return { jobId: existing.id, created: false };
  }

  const { data: inserted, error } = await admin
    .from("analysis_jobs")
    .insert({
      review_id: reviewId,
      status: "queued",
      attempt_count: 0,
      available_at: new Date().toISOString(),
    })
    .select("id")
    .single();

  if (error) {
    // Handle concurrent enqueue race on unique partial index.
    if ("code" in error && error.code === "23505") {
      const { data: raced } = await admin
        .from("analysis_jobs")
        .select("id")
        .eq("review_id", reviewId)
        .in("status", ["queued", "running"])
        .maybeSingle();
      if (raced) {
        return { jobId: raced.id, created: false };
      }
    }
    throw new Error("Failed to enqueue analysis job.");
  }

  return { jobId: inserted.id, created: true };
}

/**
 * Atomically claim the next eligible analysis job using FOR UPDATE SKIP LOCKED.
 */
export async function claimNextJob(
  admin: AppSupabaseClient,
  workerId: string,
  leaseSeconds = DEFAULT_LEASE_SECONDS,
): Promise<AnalysisJobRow | null> {
  const { data, error } = await admin.rpc("claim_next_analysis_job", {
    p_worker_id: workerId,
    p_lease_seconds: leaseSeconds,
    p_max_attempts: MAX_JOB_ATTEMPTS,
  });

  if (error) {
    throw new Error("Failed to claim next analysis job.");
  }

  return data?.[0] ?? null;
}

export async function markJobSucceeded(
  admin: AppSupabaseClient,
  jobId: string,
): Promise<void> {
  const { error } = await admin
    .from("analysis_jobs")
    .update({
      status: "succeeded",
      locked_at: null,
      locked_by: null,
      last_error_safe: null,
    })
    .eq("id", jobId);

  if (error) {
    throw new Error("Failed to mark analysis job succeeded.");
  }
}

export async function markJobFailedOrDeadLetter(
  admin: AppSupabaseClient,
  job: Pick<AnalysisJobRow, "id" | "review_id" | "attempt_count">,
  failure: {
    errorCode: string;
    safeMessage: string;
    retryable: boolean;
  },
  randomFactor = Math.random(),
): Promise<{ finalJobStatus: "failed" | "dead_letter" }> {
  const shouldDeadLetter =
    !failure.retryable || job.attempt_count >= MAX_JOB_ATTEMPTS;
  const finalJobStatus = shouldDeadLetter ? "dead_letter" : "failed";

  const nextAvailableAt = shouldDeadLetter
    ? new Date().toISOString()
    : new Date(
        Date.now() + computeRetryDelayMs(job.attempt_count, randomFactor),
      ).toISOString();

  const { error: jobErr } = await admin
    .from("analysis_jobs")
    .update({
      status: finalJobStatus,
      available_at: nextAvailableAt,
      locked_at: null,
      locked_by: null,
      last_error_safe: failure.safeMessage.slice(0, 300),
    })
    .eq("id", job.id);

  if (jobErr) {
    throw new Error("Failed to update failed analysis job.");
  }

  if (shouldDeadLetter) {
    await admin
      .from("pull_request_reviews")
      .update({
        status: "failed",
        error_code: failure.errorCode,
        error_message_safe: failure.safeMessage.slice(0, 300),
      })
      .eq("id", job.review_id);
  }

  return { finalJobStatus };
}
