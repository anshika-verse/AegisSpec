import { redirect } from "next/navigation";
import { BookOpen, ExternalLink } from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { requireAuthenticatedUser } from "@/lib/supabase/server";
import { listApprovedPolicies } from "@/lib/policy/retrieval";

export const dynamic = "force-dynamic";

const SOURCE_TYPE_LABELS: Record<
  "official" | "internal" | "engineering_guidance",
  string
> = {
  internal: "Original Engineering Control",
  engineering_guidance: "Engineering Guidance Reference",
  official: "Verified Official Reference",
};

export default async function PoliciesPage() {
  const auth = await requireAuthenticatedUser();
  if (!auth) {
    redirect("/sign-in?next=%2Fpolicies");
  }

  let policyData = null;
  let loadError = false;
  try {
    policyData = await listApprovedPolicies(auth.supabase);
  } catch {
    loadError = true;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Policy Library"
        description="Approved engineering controls and verified external references used to ground PR findings."
      />

      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <h2 className="text-sm font-semibold text-slate-900">
          Grounding &amp; provenance rules
        </h2>
        <p className="mt-1 text-sm text-slate-600">
          Original engineering controls (secret hygiene, authorization checks,
          sensitive-data logging, transport/storage, and safe error handling)
          are stored separately from external references. Unreviewed user text
          is never treated as authoritative policy.
        </p>
      </div>

      {loadError ? (
        <ErrorState
          title="Unable to load policy library"
          message="Verify that Supabase migrations are applied and your session is active."
        />
      ) : !policyData?.pack || policyData.controls.length === 0 ? (
        <EmptyState
          icon={BookOpen}
          title="No approved policy controls seeded yet"
          description="Run the database migrations and development seed script (npm run db:seed) to populate the approved AegisSpec policy pack."
        />
      ) : (
        <section className="space-y-4">
          <div className="flex flex-col gap-2 rounded-xl border border-teal-200 bg-teal-50/70 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                {policyData.pack.name} (v{policyData.pack.version})
              </h2>
              {policyData.pack.description ? (
                <p className="mt-0.5 text-xs text-slate-700">
                  {policyData.pack.description}
                </p>
              ) : null}
            </div>
            <span className="inline-flex w-fit shrink-0 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-800">
              Approved Pack
            </span>
          </div>

          <ul className="space-y-3">
            {policyData.controls.map((control) => (
              <li
                key={control.chunkId}
                className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded bg-slate-900 px-2 py-0.5 font-mono text-xs font-semibold text-white">
                      {control.controlId}
                    </span>
                    <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
                      Section {control.sectionRef}
                    </span>
                    <span className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-xs font-medium text-slate-700">
                      {SOURCE_TYPE_LABELS[control.sourceType]}
                    </span>
                  </div>
                  <span className="text-xs font-medium text-slate-500">
                    {control.category} · {control.versionLabel ?? "v1.0.0"}
                  </span>
                </div>

                <h3 className="mt-3 text-base font-semibold text-slate-900">
                  {control.title}
                </h3>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-700">
                  {control.content}
                </p>

                <div className="mt-3 flex flex-wrap items-center gap-3 text-xs text-slate-600">
                  <span>
                    Source: <strong>{control.sourceTitle}</strong>
                    {control.publisher ? ` (${control.publisher})` : ""}
                  </span>
                  {control.sourceUrl ? (
                    <a
                      href={control.sourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-medium text-teal-800 hover:underline"
                    >
                      Reference
                      <ExternalLink className="h-3 w-3" aria-hidden="true" />
                    </a>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
