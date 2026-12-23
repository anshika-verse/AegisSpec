export type DependencyConfigState = "configured" | "not_configured";

export interface DependencyHealthSummary {
  database: DependencyConfigState;
  githubApp: DependencyConfigState;
  aiProvider: DependencyConfigState;
}

function isPresent(value: string | undefined): boolean {
  return typeof value === "string" && value.trim().length > 0;
}

/**
 * Inspect server-side environment variable presence without exposing values.
 * Used by /api/health to report baseline readiness.
 */
export function getDependencyHealth(): DependencyHealthSummary {
  const databaseConfigured =
    isPresent(process.env.NEXT_PUBLIC_SUPABASE_URL) &&
    isPresent(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) &&
    isPresent(process.env.SUPABASE_SERVICE_ROLE_KEY);

  const githubConfigured =
    isPresent(process.env.GITHUB_APP_ID) &&
    isPresent(process.env.GITHUB_APP_PRIVATE_KEY) &&
    isPresent(process.env.GITHUB_WEBHOOK_SECRET);

  const aiConfigured =
    isPresent(process.env.AI_PROVIDER) &&
    isPresent(process.env.AI_API_KEY) &&
    isPresent(process.env.AI_MODEL);

  return {
    database: databaseConfigured ? "configured" : "not_configured",
    githubApp: githubConfigured ? "configured" : "not_configured",
    aiProvider: aiConfigured ? "configured" : "not_configured",
  };
}
