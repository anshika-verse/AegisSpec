import "server-only";

import crypto from "node:crypto";
import { z } from "zod";

/**
 * Verify GitHub's X-Hub-Signature-256 header against the raw request body
 * using HMAC-SHA256 and constant-time comparison.
 */
export function verifyGitHubWebhookSignature(
  rawBody: Buffer | string,
  signatureHeader: string | null | undefined,
  secret: string | null | undefined,
): boolean {
  if (!signatureHeader || !secret || secret.trim().length === 0) {
    return false;
  }

  const trimmedSig = signatureHeader.trim();
  if (!trimmedSig.startsWith("sha256=")) {
    return false;
  }

  const providedHex = trimmedSig.slice("sha256=".length);
  if (!/^[0-9a-f]{64}$/i.test(providedHex)) {
    return false;
  }

  const expectedHex = crypto
    .createHmac("sha256", secret)
    .update(rawBody)
    .digest("hex");

  const providedBuf = Buffer.from(providedHex.toLowerCase(), "utf8");
  const expectedBuf = Buffer.from(expectedHex.toLowerCase(), "utf8");

  if (providedBuf.length !== expectedBuf.length) {
    return false;
  }

  return crypto.timingSafeEqual(providedBuf, expectedBuf);
}

export function computePayloadHash(rawBody: Buffer | string): string {
  return crypto.createHash("sha256").update(rawBody).digest("hex");
}

export const SUPPORTED_PR_ACTIONS = [
  "opened",
  "synchronize",
  "reopened",
  "closed",
] as const;

export const pullRequestWebhookPayloadSchema = z.object({
  action: z.string(),
  number: z.number().int().positive(),
  installation: z.object({
    id: z.number().int().positive(),
  }),
  repository: z.object({
    id: z.number().int().positive(),
    full_name: z.string().min(1),
  }),
  pull_request: z.object({
    id: z.number().int().positive(),
    number: z.number().int().positive(),
    title: z.string().nullable().optional(),
    user: z
      .object({
        login: z.string().min(1),
      })
      .nullable()
      .optional(),
    head: z.object({
      sha: z.string().min(7).max(64),
    }),
    base: z.object({
      sha: z.string().min(7).max(64),
    }),
  }),
});

export type PullRequestWebhookPayload = z.infer<
  typeof pullRequestWebhookPayloadSchema
>;
