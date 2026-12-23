import { NextRequest } from "next/server";
import { apiSuccess } from "@/lib/api/response";
import { getDependencyHealth } from "@/lib/env";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

/**
 * GET /api/health
 * Public minimal health check reporting application status and dependency readiness
 * without exposing sensitive configuration values.
 * Optional ?probe=1 runs a bounded database reachability check when configured.
 */
export async function GET(request?: NextRequest) {
  const dependencies = getDependencyHealth();
  const shouldProbe = request?.nextUrl?.searchParams.get("probe") === "1";

  let databaseConnectivity: "not_checked" | "reachable" | "unreachable" =
    "not_checked";

  if (shouldProbe && dependencies.database === "configured") {
    try {
      const admin = createSupabaseAdminClient();
      const { error } = await Promise.race([
        admin.from("policy_packs").select("id").limit(1),
        new Promise<{ error: Error }>((resolve) =>
          setTimeout(() => resolve({ error: new Error("timeout") }), 3000),
        ),
      ]);
      databaseConnectivity = error ? "unreachable" : "reachable";
    } catch {
      databaseConnectivity = "unreachable";
    }
  }

  return apiSuccess(
    {
      status: databaseConnectivity === "unreachable" ? ("degraded" as const) : ("ok" as const),
      service: "aegisspec" as const,
      timestamp: new Date().toISOString(),
      dependencies,
      ...(shouldProbe ? { connectivity: { database: databaseConnectivity } } : {}),
    },
    databaseConnectivity === "unreachable" ? 503 : 200,
  );
}
