import "server-only";

import crypto from "node:crypto";
import { sanitizeRedirectPath } from "@/lib/auth/redirect";

const INSTALL_STATE_TTL_MS = 10 * 60 * 1000;

export interface GitHubInstallStatePayload {
  userId: string;
  nonce: string;
  returnTo: string;
  issuedAt: number;
}

function getSigningSecret(): string {
  const secret = process.env.AUTH_SECRET?.trim();
  if (!secret || secret.length < 16) {
    throw new Error(
      "AUTH_SECRET must be configured (at least 16 characters) to sign GitHub install state.",
    );
  }
  return secret;
}

function signPayload(encodedPayload: string, secret: string): string {
  return crypto
    .createHmac("sha256", secret)
    .update(encodedPayload)
    .digest("base64url");
}

/**
 * Create an HMAC-signed, time-bounded install state token bound to userId.
 */
export function createSignedInstallState(
  userId: string,
  returnTo = "/settings",
): { token: string; nonce: string } {
  const secret = getSigningSecret();
  const nonce = crypto.randomBytes(16).toString("hex");
  const payload: GitHubInstallStatePayload = {
    userId,
    nonce,
    returnTo: sanitizeRedirectPath(returnTo, "/settings"),
    issuedAt: Date.now(),
  };

  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString(
    "base64url",
  );
  const sig = signPayload(encoded, secret);
  return { token: `${encoded}.${sig}`, nonce };
}

/**
 * Verify an HMAC-signed install state token against the current user and cookie nonce.
 */
export function verifySignedInstallState(
  token: string | null | undefined,
  expectedUserId: string,
  expectedNonce: string | null | undefined,
): GitHubInstallStatePayload | null {
  if (!token || !expectedNonce) {
    return null;
  }

  const parts = token.split(".");
  if (parts.length !== 2) {
    return null;
  }

  const [encoded, providedSig] = parts;
  if (!encoded || !providedSig) {
    return null;
  }

  let secret: string;
  try {
    secret = getSigningSecret();
  } catch {
    return null;
  }

  const expectedSig = signPayload(encoded, secret);
  const providedBuf = Buffer.from(providedSig, "utf8");
  const expectedBuf = Buffer.from(expectedSig, "utf8");

  if (
    providedBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(providedBuf, expectedBuf)
  ) {
    return null;
  }

  try {
    const raw = Buffer.from(encoded, "base64url").toString("utf8");
    const parsed = JSON.parse(raw) as Partial<GitHubInstallStatePayload>;

    if (
      typeof parsed.userId !== "string" ||
      typeof parsed.nonce !== "string" ||
      typeof parsed.returnTo !== "string" ||
      typeof parsed.issuedAt !== "number"
    ) {
      return null;
    }

    if (parsed.userId !== expectedUserId) {
      return null;
    }

    const nonceBufA = Buffer.from(parsed.nonce, "utf8");
    const nonceBufB = Buffer.from(expectedNonce, "utf8");
    if (
      nonceBufA.length !== nonceBufB.length ||
      !crypto.timingSafeEqual(nonceBufA, nonceBufB)
    ) {
      return null;
    }

    if (Date.now() - parsed.issuedAt > INSTALL_STATE_TTL_MS) {
      return null;
    }

    return {
      userId: parsed.userId,
      nonce: parsed.nonce,
      returnTo: sanitizeRedirectPath(parsed.returnTo, "/settings"),
      issuedAt: parsed.issuedAt,
    };
  } catch {
    return null;
  }
}
