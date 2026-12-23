import { createBrowserClient } from "@supabase/ssr";
import type { Database } from "@/lib/supabase/database.types";
import { getSupabasePublicConfig } from "@/lib/supabase/config";

/**
 * Create a browser-safe Supabase client using only the public URL and anon key.
 * Never imports or accesses the service-role key.
 */
export function createSupabaseBrowserClient() {
  const config = getSupabasePublicConfig();
  if (!config) {
    throw new Error(
      "Supabase public environment variables are not configured.",
    );
  }

  return createBrowserClient<Database>(config.url, config.anonKey);
}
