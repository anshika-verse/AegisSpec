import { redirect } from "next/navigation";
import { PageHeader } from "@/components/ui/page-header";
import { ErrorState } from "@/components/ui/error-state";
import { AuditHistoryView } from "@/components/audit/audit-history-view";
import { requireAuthenticatedUser } from "@/lib/supabase/server";
import { listAuditEventsForUser } from "@/lib/db/findings";
import { listConnectedRepositoriesForUser } from "@/lib/db/installations";

export const dynamic = "force-dynamic";

export default async function AuditPage() {
  const auth = await requireAuthenticatedUser();
  if (!auth) {
    redirect("/sign-in?next=%2Faudit");
  }

  let events = null;
  let repositories: Awaited<
    ReturnType<typeof listConnectedRepositoriesForUser>
  >["repositories"] = [];

  try {
    const [auditRows, repoData] = await Promise.all([
      listAuditEventsForUser(auth.supabase, auth.user.id, { limit: 100 }),
      listConnectedRepositoriesForUser(auth.supabase, auth.user.id),
    ]);
    events = auditRows;
    repositories = repoData.repositories;
  } catch {
    events = null;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Audit History"
        description="Chronological, redacted record of webhook receipts, reviews, findings, and human dispositions."
      />
      {events === null ? (
        <ErrorState
          title="Unable to load audit history"
          message="Verify that Supabase migrations are applied and your session is active."
        />
      ) : (
        <AuditHistoryView events={events} repositories={repositories} />
      )}
    </div>
  );
}
