import { NextResponse } from "next/server";
import { z } from "zod";

export const apiErrorCodeSchema = z.enum([
  "VALIDATION_ERROR",
  "UNAUTHORIZED",
  "FORBIDDEN",
  "NOT_FOUND",
  "CONFLICT",
  "RATE_LIMITED",
  "INTERNAL_ERROR",
]);

export type ApiErrorCode = z.infer<typeof apiErrorCodeSchema>;

export interface ApiSuccessEnvelope<T> {
  data: T;
  requestId: string;
}

export interface ApiErrorEnvelope {
  error: {
    code: ApiErrorCode;
    message: string;
    details: unknown[];
  };
  requestId: string;
}

/** Generate a unique request identifier for tracing API calls and logs. */
export function generateRequestId(): string {
  return `req_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
}

/** Return a standardized JSON success response matching API.md conventions. */
export function apiSuccess<T>(
  data: T,
  status = 200,
  requestId = generateRequestId(),
): NextResponse<ApiSuccessEnvelope<T>> {
  return NextResponse.json(
    {
      data,
      requestId,
    },
    {
      status,
      headers: {
        "X-Request-Id": requestId,
        "Cache-Control": "no-store",
      },
    },
  );
}

/** Return a standardized JSON error response without exposing internal secrets or stacks. */
export function apiError(
  code: ApiErrorCode,
  message: string,
  status = 400,
  details: unknown[] = [],
  requestId = generateRequestId(),
): NextResponse<ApiErrorEnvelope> {
  return NextResponse.json(
    {
      error: {
        code,
        message,
        details,
      },
      requestId,
    },
    {
      status,
      headers: {
        "X-Request-Id": requestId,
        "Cache-Control": "no-store",
      },
    },
  );
}
