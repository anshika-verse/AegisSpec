import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { getFindingDetailForUser, type AuditEventView } from "@/lib/db/findings";
import type { AppSupabaseClient } from "@/lib/db/queries";
import { resetRateLimitsForTests } from "@/lib/api/rate-limit";

vi.mock("@/lib/supabase/server", () => ({
  requireAuthenticatedUser: vi.fn(),
  getAuthenticatedUser: vi.fn(),
  createSupabaseServerClient: vi.fn(),
}));

vi.mock("@/lib/supabase/admin", () => ({
  createSupabaseAdminClient: vi.fn(),
}));

import { requireAuthenticatedUser } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { GET as getFindingRoute } from "@/app/api/findings/[findingId]/route";
import { PATCH as patchDispositionRoute } from "@/app/api/findings/[findingId]/disposition/route";
import { GET as auditEventsRoute } from "@/app/api/audit-events/route";

type Row = Record<string, unknown>;

function createStatefulFindingSupabase(seed: Record<string, Row[]>) {
  const tables: Record<string, Row[]> = {
    github_installations: [],
    repositories: [],
    pull_request_reviews: [],
    findings: [],
    finding_citations: [],
    policy_chunks: [],
    policy_sources: [],
    audit_events: [],
    ...seed,
  };

  let seq = 1;
  const nextId = () => `00000000-0000-4000-9000-${String(seq++).padStart(12, "0")}`;

  const client = {
    tables,
    from(tableName: string) {
      const filters: Array<(r: Row) => boolean> = [];
      let op: "select" | "insert" | "update" = "select";
      let payload: Row = {};
      let orderCol: string | null = null;
      let orderAsc = true;

      const exec = () => {
        const list = tables[tableName] ?? (tables[tableName] = []);
        if (op === "insert") {
          const item = { id: nextId(), created_at: new Date().toISOString(), ...payload };
          list.push(item);
          return { data: [item], error: null };
        }
        let matched = list.filter((r) => filters.every((f) => f(r)));
        if (op === "update") {
          matched = matched.map((r) => {
            Object.assign(r, payload, { updated_at: new Date().toISOString() });
            return r;
          });
        }
        if (orderCol) {
          matched = [...matched].sort((a, b) => {
            const av = String(a[orderCol!] ?? "");
            const bv = String(b[orderCol!] ?? "");
            return orderAsc ? av.localeCompare(bv) : bv.localeCompare(av);
          });
        }
        return { data: matched, error: null };
      };

      const builder = {
        select() {
          return builder;
        },
        insert(p: Row) {
          op = "insert";
          payload = p;
          return builder;
        },
        update(p: Row) {
          op = "update";
          payload = p;
          return builder;
        },
        eq(col: string, val: unknown) {
          filters.push((r) => r[col] === val);
          return builder;
        },
        in(col: string, vals: unknown[]) {
          filters.push((r) => vals.includes(r[col]));
          return builder;
        },
        order(col: string, opts?: { ascending?: boolean }) {
          orderCol = col;
          orderAsc = opts?.ascending ?? true;
          return builder;
        },
        range(fromIdx: number, toIdx: number) {
          const res = exec();
          return Promise.resolve({
            data: res.data.slice(fromIdx, toIdx + 1),
            error: null,
          });
        },
        async single() {
          const res = exec();
          return { data: res.data[0] ?? null, error: null };
        },
        async maybeSingle() {
          const res = exec();
          return { data: res.data[0] ?? null, error: null };
        },
        then<TResult1 = { data: Row[]; error: null }>(
          onfulfilled?:
            | ((value: { data: Row[]; error: null }) => TResult1 | PromiseLike<TResult1>)
            | null,
        ) {
          return Promise.resolve(exec()).then(onfulfilled);
        },
      };

      return builder;
    },
  };

  return client;
}

describe("Human review disposition and audit trail", () => {
  const userA = "11111111-1111-4111-8111-111111111111";
  const userB = "22222222-2222-4222-8222-222222222222";
  const findingA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const findingB = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

  beforeEach(() => {
    vi.resetAllMocks();
    resetRateLimitsForTests();
  });

  it("rejects unauthenticated requests across finding, disposition, and audit endpoints", async () => {
    vi.mocked(requireAuthenticatedUser).mockResolvedValue(null);

    const fRes = await getFindingRoute(
      new NextRequest(`http://localhost:3000/api/findings/${findingA}`),
      { params: Promise.resolve({ findingId: findingA }) },
    );
    expect(fRes.status).toBe(401);

    const pRes = await patchDispositionRoute(
      new NextRequest(
        `http://localhost:3000/api/findings/${findingA}/disposition`,
        {
          method: "PATCH",
          body: JSON.stringify({ disposition: "valid" }),
        },
      ),
      { params: Promise.resolve({ findingId: findingA }) },
    );
    expect(pRes.status).toBe(401);

    const aRes = await auditEventsRoute(
      new NextRequest("http://localhost:3000/api/audit-events"),
    );
    expect(aRes.status).toBe(401);
  });

  it("rejects invalid disposition values with 400", async () => {
    vi.mocked(requireAuthenticatedUser).mockResolvedValue({
      user: { id: userA } as never,
      supabase: {} as never,
    });

    const badRes = await patchDispositionRoute(
      new NextRequest(
        `http://localhost:3000/api/findings/${findingA}/disposition`,
        {
          method: "PATCH",
          body: JSON.stringify({ disposition: "certified_compliant" }),
        },
      ),
      { params: Promise.resolve({ findingId: findingA }) },
    );
    expect(badRes.status).toBe(400);
  });

  it("prevents cross-tenant finding inspection or disposition modification", async () => {
    const db = createStatefulFindingSupabase({
      github_installations: [
        { id: "inst-a", owner_user_id: userA },
        { id: "inst-b", owner_user_id: userB },
      ],
      repositories: [
        { id: "repo-a", installation_id: "inst-a", full_name: "alice/app" },
        { id: "repo-b", installation_id: "inst-b", full_name: "bob/app" },
      ],
      pull_request_reviews: [
        { id: "rev-a", repository_id: "repo-a", github_pr_number: 1, head_sha: "aaa" },
        { id: "rev-b", repository_id: "repo-b", github_pr_number: 2, head_sha: "bbb" },
      ],
      findings: [
        {
          id: findingA,
          review_id: "rev-a",
          fingerprint: "fp-a",
          title: "Alice Finding",
          description: "Desc",
          severity: "high",
          confidence: 90,
          verification_status: "verified",
          disposition: "open",
          created_at: "2026-12-12T00:00:00Z",
          updated_at: "2026-12-12T00:00:00Z",
        },
        {
          id: findingB,
          review_id: "rev-b",
          fingerprint: "fp-b",
          title: "Bob Finding",
          description: "Desc",
          severity: "critical",
          confidence: 95,
          verification_status: "verified",
          disposition: "open",
          created_at: "2026-12-12T00:00:00Z",
          updated_at: "2026-12-12T00:00:00Z",
        },
      ],
    });

    const crossRead = await getFindingDetailForUser(
      db as unknown as AppSupabaseClient,
      userA,
      findingB,
    );
    expect(crossRead).toBeNull();

    vi.mocked(requireAuthenticatedUser).mockResolvedValue({
      user: { id: userA } as never,
      supabase: db as never,
    });

    const crossPatch = await patchDispositionRoute(
      new NextRequest(
        `http://localhost:3000/api/findings/${findingB}/disposition`,
        {
          method: "PATCH",
          body: JSON.stringify({ disposition: "false_positive" }),
        },
      ),
      { params: Promise.resolve({ findingId: findingB }) },
    );
    expect(crossPatch.status).toBe(404);
    expect(db.tables.findings?.[1]?.disposition).toBe("open");
  });

  it("persists human disposition, records redacted audit event, and exposes it in audit history", async () => {
    const db = createStatefulFindingSupabase({
      github_installations: [{ id: "inst-a", owner_user_id: userA }],
      repositories: [
        { id: "repo-a", installation_id: "inst-a", full_name: "alice/app" },
      ],
      pull_request_reviews: [
        { id: "rev-a", repository_id: "repo-a", github_pr_number: 1, head_sha: "abc1234" },
      ],
      findings: [
        {
          id: findingA,
          review_id: "rev-a",
          fingerprint: "fp-a",
          title: "Hardcoded synthetic key",
          description: "Desc",
          severity: "high",
          confidence: 90,
          verification_status: "verified",
          disposition: "open",
          created_at: "2026-12-12T00:00:00Z",
          updated_at: "2026-12-12T00:00:00Z",
        },
      ],
    });

    vi.mocked(requireAuthenticatedUser).mockResolvedValue({
      user: { id: userA, user_metadata: { user_name: "alice" } } as never,
      supabase: db as never,
    });
    vi.mocked(createSupabaseAdminClient).mockReturnValue(db as never);

    const syntheticLeakInNote = `${"ghp"}_${"SyntheticTestToken0000000000000000"}`;
    const patchRes = await patchDispositionRoute(
      new NextRequest(
        `http://localhost:3000/api/findings/${findingA}/disposition`,
        {
          method: "PATCH",
          body: JSON.stringify({
            disposition: "false_positive",
            rationale: `Test fixture value ${syntheticLeakInNote}`,
          }),
        },
      ),
      { params: Promise.resolve({ findingId: findingA }) },
    );

    expect(patchRes.status).toBe(200);
    expect(db.tables.findings?.[0]?.disposition).toBe("false_positive");

    const auditRes = await auditEventsRoute(
      new NextRequest("http://localhost:3000/api/audit-events"),
    );
    expect(auditRes.status).toBe(200);
    const auditJson = (await auditRes.json()) as {
      data: { events: AuditEventView[] };
    };
    expect(auditJson.data.events).toHaveLength(1);

    const evt = auditJson.data.events[0]!;
    expect(evt.eventType).toBe("finding.disposition_changed");
    expect(evt.actorType).toBe("user");
    expect(evt.actorId).toBe(userA);
    expect(evt.detailsRedacted).toMatchObject({
      actorLabel: "alice",
      previousState: "open",
      newState: "false_positive",
    });
    expect(JSON.stringify(evt)).not.toContain(syntheticLeakInNote);
  });
});
