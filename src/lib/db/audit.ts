import "server-only";

import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import type { Json } from "@/lib/supabase/database.types";

export interface AuditEventInput {
  installationId?: string | null;
  repositoryId?: string | null;
  reviewId?: string | null;
  findingId?: string | null;
  actorType: "user" | "system" | "github";
  actorId?: string | null;
  eventType: string;
  detailsRedacted?: Record<string, Json>;
}

/**
 * Append a redacted audit event using the server-only service client.
 * Never throws out raw secrets; logs only safe metadata.
 */
export async function recordAuditEvent(input: AuditEventInput): Promise<void> {
  try {
    const admin = createSupabaseAdminClient();
    await admin.from("audit_events").insert({
      installation_id: input.installationId ?? null,
      repository_id: input.repositoryId ?? null,
      review_id: input.reviewId ?? null,
      finding_id: input.findingId ?? null,
      actor_type: input.actorType,
      actor_id: input.actorId ?? null,
      event_type: input.eventType,
      details_redacted: input.detailsRedacted ?? {},
    });
  } catch {
    // Audit logging failure must not leak credentials or crash request handling.
  }
}
