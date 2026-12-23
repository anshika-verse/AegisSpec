import "server-only";

import type { AppSupabaseClient } from "@/lib/db/queries";
import {
  claimNextJob,
  markJobFailedOrDeadLetter,
  markJobSucceeded,
  type AnalysisJobRow,
} from "@/lib/queue/jobs";
import { recordAuditEvent } from "@/lib/db/audit";
import { ingestAndScanPullRequest } from "@/lib/analysis/intake";
import { runAnalysisPipeline } from "@/lib/analysis/pipeline";
import { persistReviewAnalysisResult } from "@/lib/db/persist-review";
import { publishGitHubCheckRun } from "@/lib/github/check-runs";

export class JobProcessingError extends Error {
  readonly code: string;
  readonly retryable: boolean;

  constructor(code: string, safeMessage: string, retryable: boolean) {
    super(safeMessage);
    this.code = code;
    this.retryable = retryable;
  }
}

export type ReviewJobProcessor = (
  admin: AppSupabaseClient,
  job: AnalysisJobRow,
) => Promise<void>;

/**
 * Default end-to-end review processor:
 * intake -> policy retrieval & auditor/verifier -> transactional DB persistence -> idempotent Check Run.
 */
const defaultReviewProcessor: ReviewJobProcessor = async (admin, job) => {
  const intake = await ingestAndScanPullRequest(admin, job.review_id);
  const pipelineResult = await runAnalysisPipeline(admin, intake);
  const persisted = await persistReviewAnalysisResult(
    admin,
    intake,
    pipelineResult,
  );

  const checkResult = await publishGitHubCheckRun({
    githubInstallationId: intake.githubInstallationId,
    repositoryFullName: intake.repositoryFullName,
    reviewId: intake.reviewId,
    headSha: intake.headSha,
    findings: pipelineResult.findings,
    summary: persisted.summary,
    policyPackVersion: pipelineResult.policyPackVersion,
  });

  if (checkResult.status === "published") {
    await recordAuditEvent({
      installationId: intake.installationId,
      repositoryId: intake.repositoryId,
      reviewId: intake.reviewId,
      actorType: "github",
      actorId: String(intake.githubInstallationId),
      eventType: "check_run.published",
      detailsRedacted: {
        action: checkResult.action ?? "created",
        checkRunId: checkResult.checkRunId ?? null,
        headSha: intake.headSha,
        conclusion: checkResult.conclusion ?? "neutral",
      },
    });
    return;
  }

  await recordAuditEvent({
    installationId: intake.installationId,
    repositoryId: intake.repositoryId,
    reviewId: intake.reviewId,
    actorType: "system",
    actorId: "worker",
    eventType: "check_run.publish_failed",
    detailsRedacted: {
      status: checkResult.status,
      headSha: intake.headSha,
    },
  });

  if (checkResult.status === "failed_transient") {
    throw new JobProcessingError(
      "GITHUB_CHECK_RUN_TRANSIENT",
      "Temporary GitHub API error while publishing Check Run; findings preserved.",
      true,
    );
  }
};

export interface ProcessJobOutcome {
  processed: boolean;
  jobId: string | null;
  reviewId: string | null;
  finalStatus: "idle" | "succeeded" | "failed" | "dead_letter";
}

export async function processClaimedJob(
  admin: AppSupabaseClient,
  job: AnalysisJobRow,
  processor: ReviewJobProcessor = defaultReviewProcessor,
): Promise<ProcessJobOutcome> {
  await admin
    .from("pull_request_reviews")
    .update({
      status: "analyzing",
      started_at: new Date().toISOString(),
      error_code: null,
      error_message_safe: null,
    })
    .eq("id", job.review_id);

  try {
    await processor(admin, job);
    await markJobSucceeded(admin, job.id);

    await recordAuditEvent({
      reviewId: job.review_id,
      actorType: "system",
      actorId: job.locked_by ?? "worker",
      eventType: "review.job_succeeded",
      detailsRedacted: {
        jobId: job.id,
        attemptCount: job.attempt_count,
      },
    });

    return {
      processed: true,
      jobId: job.id,
      reviewId: job.review_id,
      finalStatus: "succeeded",
    };
  } catch (err) {
    const isKnown = err instanceof JobProcessingError;
    const errorCode = isKnown ? err.code : "WORKER_EXECUTION_ERROR";
    const safeMessage = isKnown
      ? err.message
      : "An unexpected error occurred while processing the review job.";
    const retryable = isKnown ? err.retryable : true;

    const { finalJobStatus } = await markJobFailedOrDeadLetter(admin, job, {
      errorCode,
      safeMessage,
      retryable,
    });

    await recordAuditEvent({
      reviewId: job.review_id,
      actorType: "system",
      actorId: job.locked_by ?? "worker",
      eventType:
        finalJobStatus === "dead_letter"
          ? "review.job_dead_lettered"
          : "review.job_retry_scheduled",
      detailsRedacted: {
        jobId: job.id,
        attemptCount: job.attempt_count,
        errorCode,
      },
    });

    return {
      processed: true,
      jobId: job.id,
      reviewId: job.review_id,
      finalStatus: finalJobStatus,
    };
  }
}

export async function runNextQueuedJob(
  admin: AppSupabaseClient,
  workerId: string,
  processor: ReviewJobProcessor = defaultReviewProcessor,
): Promise<ProcessJobOutcome> {
  const job = await claimNextJob(admin, workerId);
  if (!job) {
    return {
      processed: false,
      jobId: null,
      reviewId: null,
      finalStatus: "idle",
    };
  }

  return processClaimedJob(admin, job, processor);
}
