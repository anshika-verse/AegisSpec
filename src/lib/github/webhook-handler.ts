import "server-only";

import type { AppSupabaseClient } from "@/lib/db/queries";
import { enqueueAnalysisJob } from "@/lib/queue/jobs";
import {
  computePayloadHash,
  pullRequestWebhookPayloadSchema,
} from "@/lib/github/webhook";
import { recordAuditEvent } from "@/lib/db/audit";

export interface WebhookHandleResult {
  httpStatus: 200 | 202 | 400;
  body:
    | { duplicate: true; deliveryId: string }
    | { idempotent: true; deliveryId: string; reviewId: string; status: string }
    | { ignored: true; deliveryId: string; reason: string }
    | { cancelled: true; deliveryId: string; prNumber: number }
    | { queued: true; deliveryId: string; reviewId: string; jobId: string }
    | { error: string };
}

const QUEUEABLE_PR_ACTIONS = new Set(["opened", "synchronize", "reopened"]);

/**
 * Process an HMAC-verified GitHub webhook payload with delivery idempotency
 * and non-blocking review/job queueing.
 */
export async function processVerifiedGitHubWebhook(
  admin: AppSupabaseClient,
  params: {
    deliveryId: string;
    eventType: string;
    rawBody: Buffer;
  },
): Promise<WebhookHandleResult> {
  let jsonBody: unknown;
  try {
    jsonBody = JSON.parse(params.rawBody.toString("utf8"));
  } catch {
    return { httpStatus: 400, body: { error: "Malformed JSON payload." } };
  }

  const action =
    typeof jsonBody === "object" &&
    jsonBody !== null &&
    "action" in jsonBody &&
    typeof (jsonBody as { action: unknown }).action === "string"
      ? (jsonBody as { action: string }).action
      : null;

  const repoGithubId =
    typeof jsonBody === "object" &&
    jsonBody !== null &&
    "repository" in jsonBody &&
    typeof (jsonBody as { repository?: { id?: unknown } }).repository?.id ===
      "number"
      ? (jsonBody as { repository: { id: number } }).repository.id
      : null;

  const payloadHash = computePayloadHash(params.rawBody);

  // Record delivery idempotently first.
  const { error: deliveryInsertError } = await admin
    .from("webhook_deliveries")
    .insert({
      github_delivery_id: params.deliveryId,
      event_type: params.eventType,
      action,
      repository_github_id: repoGithubId,
      payload_hash: payloadHash,
      processing_status: "received",
    });

  if (deliveryInsertError) {
    if (
      "code" in deliveryInsertError &&
      deliveryInsertError.code === "23505"
    ) {
      return {
        httpStatus: 200,
        body: { duplicate: true, deliveryId: params.deliveryId },
      };
    }
    throw new Error("Failed to record webhook delivery.");
  }

  // Ignore unsupported events or actions safely.
  if (
    params.eventType !== "pull_request" ||
    !action ||
    (!QUEUEABLE_PR_ACTIONS.has(action) && action !== "closed")
  ) {
    await admin
      .from("webhook_deliveries")
      .update({
        processing_status: "ignored",
        processed_at: new Date().toISOString(),
      })
      .eq("github_delivery_id", params.deliveryId);

    return {
      httpStatus: 200,
      body: {
        ignored: true,
        deliveryId: params.deliveryId,
        reason: "unsupported_event_or_action",
      },
    };
  }

  const parsedPayload = pullRequestWebhookPayloadSchema.safeParse(jsonBody);
  if (!parsedPayload.success) {
    await admin
      .from("webhook_deliveries")
      .update({
        processing_status: "failed",
        processed_at: new Date().toISOString(),
        safe_error: "invalid_pull_request_payload",
      })
      .eq("github_delivery_id", params.deliveryId);

    return {
      httpStatus: 400,
      body: { error: "Invalid pull_request webhook payload." },
    };
  }

  const payload = parsedPayload.data;

  // Verify the repository is connected and its installation is active.
  const { data: repoRow } = await admin
    .from("repositories")
    .select("id, installation_id")
    .eq("github_repo_id", payload.repository.id)
    .maybeSingle();

  if (!repoRow) {
    await admin
      .from("webhook_deliveries")
      .update({
        processing_status: "ignored",
        processed_at: new Date().toISOString(),
        safe_error: "repository_not_connected",
      })
      .eq("github_delivery_id", params.deliveryId);

    return {
      httpStatus: 200,
      body: {
        ignored: true,
        deliveryId: params.deliveryId,
        reason: "repository_not_connected",
      },
    };
  }

  const { data: instRow } = await admin
    .from("github_installations")
    .select("id, github_installation_id, status")
    .eq("id", repoRow.installation_id)
    .maybeSingle();

  if (
    !instRow ||
    instRow.status !== "active" ||
    instRow.github_installation_id !== payload.installation.id
  ) {
    await admin
      .from("webhook_deliveries")
      .update({
        processing_status: "ignored",
        processed_at: new Date().toISOString(),
        safe_error: "installation_inactive",
      })
      .eq("github_delivery_id", params.deliveryId);

    return {
      httpStatus: 200,
      body: {
        ignored: true,
        deliveryId: params.deliveryId,
        reason: "installation_inactive",
      },
    };
  }

  // Handle PR closed -> cancel queued work cleanly.
  if (action === "closed") {
    const { data: cancelledReviews } = await admin
      .from("pull_request_reviews")
      .update({ status: "cancelled" })
      .eq("repository_id", repoRow.id)
      .eq("github_pr_number", payload.pull_request.number)
      .eq("status", "queued")
      .select("id");

    const cancelledIds = (cancelledReviews ?? []).map((r) => r.id);
    if (cancelledIds.length > 0) {
      await admin
        .from("analysis_jobs")
        .update({ status: "dead_letter", last_error_safe: "pr_closed" })
        .in("review_id", cancelledIds)
        .eq("status", "queued");
    }

    await admin
      .from("webhook_deliveries")
      .update({
        processing_status: "processed",
        processed_at: new Date().toISOString(),
      })
      .eq("github_delivery_id", params.deliveryId);

    return {
      httpStatus: 200,
      body: {
        cancelled: true,
        deliveryId: params.deliveryId,
        prNumber: payload.pull_request.number,
      },
    };
  }

  // Idempotent handling for retries targeting an already-completed exact head SHA.
  const { data: existingReview } = await admin
    .from("pull_request_reviews")
    .select("id, status")
    .eq("repository_id", repoRow.id)
    .eq("github_pr_number", payload.pull_request.number)
    .eq("head_sha", payload.pull_request.head.sha)
    .maybeSingle();

  if (existingReview && existingReview.status === "completed") {
    await admin
      .from("webhook_deliveries")
      .update({
        processing_status: "processed",
        processed_at: new Date().toISOString(),
      })
      .eq("github_delivery_id", params.deliveryId);

    return {
      httpStatus: 200,
      body: {
        idempotent: true,
        deliveryId: params.deliveryId,
        reviewId: existingReview.id,
        status: existingReview.status,
      },
    };
  }

  // Upsert review record for (repository_id, github_pr_number, head_sha).
  const { data: reviewRow, error: reviewError } = await admin
    .from("pull_request_reviews")
    .upsert(
      {
        repository_id: repoRow.id,
        github_pr_number: payload.pull_request.number,
        github_pr_id: payload.pull_request.id,
        head_sha: payload.pull_request.head.sha,
        base_sha: payload.pull_request.base.sha,
        title: payload.pull_request.title ?? null,
        author_login: payload.pull_request.user?.login ?? null,
        status: "queued",
      },
      { onConflict: "repository_id,github_pr_number,head_sha" },
    )
    .select("id")
    .single();

  if (reviewError || !reviewRow) {
    throw new Error("Failed to upsert pull request review.");
  }

  const { jobId } = await enqueueAnalysisJob(admin, reviewRow.id);

  await admin
    .from("webhook_deliveries")
    .update({
      processing_status: "queued",
      processed_at: new Date().toISOString(),
    })
    .eq("github_delivery_id", params.deliveryId);

  await recordAuditEvent({
    installationId: instRow.id,
    repositoryId: repoRow.id,
    reviewId: reviewRow.id,
    actorType: "github",
    actorId: params.deliveryId,
    eventType: "webhook.review_queued",
    detailsRedacted: {
      action,
      prNumber: payload.pull_request.number,
      headSha: payload.pull_request.head.sha,
      jobId,
    },
  });

  return {
    httpStatus: 202,
    body: {
      queued: true,
      deliveryId: params.deliveryId,
      reviewId: reviewRow.id,
      jobId,
    },
  };
}
