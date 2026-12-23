import { NextRequest } from "next/server";
import { apiError, apiSuccess } from "@/lib/api/response";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { verifyGitHubWebhookSignature } from "@/lib/github/webhook";
import { processVerifiedGitHubWebhook } from "@/lib/github/webhook-handler";

export async function POST(request: NextRequest) {
  const webhookSecret = process.env.GITHUB_WEBHOOK_SECRET?.trim();
  if (!webhookSecret) {
    return apiError(
      "INTERNAL_ERROR",
      "Webhook endpoint is not configured.",
      500,
    );
  }

  // Read raw request bytes before any JSON parsing for HMAC verification.
  const rawBody = Buffer.from(await request.arrayBuffer());
  const signature = request.headers.get("x-hub-signature-256");

  if (!verifyGitHubWebhookSignature(rawBody, signature, webhookSecret)) {
    return apiError("UNAUTHORIZED", "Invalid webhook signature.", 401);
  }

  const deliveryId = request.headers.get("x-github-delivery")?.trim();
  const eventType = request.headers.get("x-github-event")?.trim();

  if (!deliveryId || !eventType) {
    return apiError(
      "VALIDATION_ERROR",
      "Missing required GitHub delivery headers.",
      400,
    );
  }

  try {
    const admin = createSupabaseAdminClient();
    const result = await processVerifiedGitHubWebhook(admin, {
      deliveryId,
      eventType,
      rawBody,
    });

    if (result.httpStatus === 400 && "error" in result.body) {
      return apiError("VALIDATION_ERROR", result.body.error, 400);
    }

    return apiSuccess(result.body, result.httpStatus);
  } catch {
    return apiError(
      "INTERNAL_ERROR",
      "Failed to process webhook delivery.",
      500,
    );
  }
}
