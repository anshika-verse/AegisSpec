import crypto from "node:crypto";
import { NextRequest } from "next/server";
import { apiError, apiSuccess } from "@/lib/api/response";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { runNextQueuedJob } from "@/lib/worker/runner";

function verifyWorkerAuthorization(
  authHeader: string | null,
  expectedSecret: string | undefined,
): boolean {
  if (!authHeader || !expectedSecret || expectedSecret.trim().length < 16) {
    return false;
  }

  const prefix = "Bearer ";
  if (!authHeader.startsWith(prefix)) {
    return false;
  }

  const provided = authHeader.slice(prefix.length).trim();
  const a = Buffer.from(provided, "utf8");
  const b = Buffer.from(expectedSecret.trim(), "utf8");

  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export async function POST(request: NextRequest) {
  const authorized = verifyWorkerAuthorization(
    request.headers.get("authorization"),
    process.env.WORKER_SECRET,
  );

  if (!authorized) {
    return apiError("UNAUTHORIZED", "Invalid worker authorization.", 401);
  }

  try {
    const admin = createSupabaseAdminClient();
    const workerId = `api-worker-${crypto.randomUUID().slice(0, 8)}`;
    const outcome = await runNextQueuedJob(admin, workerId);
    return apiSuccess(outcome);
  } catch {
    return apiError("INTERNAL_ERROR", "Worker execution failed.", 500);
  }
}
