import { describe, it, expect, vi, beforeEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import { sanitizeRedirectPath } from "@/lib/auth/redirect";
import {
  getDashboardDataForUser,
  getReviewByIdForUser,
  type AppSupabaseClient,
} from "@/lib/db/queries";

vi.mock("@/lib/supabase/server", () => ({
  requireAuthenticatedUser: vi.fn(),
  getAuthenticatedUser: vi.fn(),
  createSupabaseServerClient: vi.fn(),
}));

import { requireAuthenticatedUser } from "@/lib/supabase/server";
import { GET as getReviewsRoute } from "@/app/api/reviews/route";
import { GET as getReviewByIdRoute } from "@/app/api/reviews/[reviewId]/route";

type Row = Record<string, unknown>;

function createInMemorySupabase(tables: Record<string, Row[]>): AppSupabaseClient {
  const client = {
    from(tableName: string) {
      let rows = [...(tables[tableName] ?? [])];

      const builder = {
        select() {
          return builder;
        },
        eq(col: string, val: unknown) {
          rows = rows.filter((r) => r[col] === val);
          return builder;
        },
        neq(col: string, val: unknown) {
          rows = rows.filter((r) => r[col] !== val);
          return builder;
        },
        in(col: string, vals: unknown[]) {
          rows = rows.filter((r) => vals.includes(r[col]));
          return builder;
        },
        order(col: string, opts?: { ascending?: boolean }) {
          const asc = opts?.ascending ?? true;
          rows.sort((a, b) => {
            const av = String(a[col] ?? "");
            const bv = String(b[col] ?? "");
            return asc ? av.localeCompare(bv) : bv.localeCompare(av);
          });
          return builder;
        },
        limit(n: number) {
          rows = rows.slice(0, n);
          return builder;
        },
        async maybeSingle() {
          return { data: rows[0] ?? null, error: null };
        },
        then<TResult1 = { data: Row[]; error: null }>(
          onfulfilled?:
            | ((value: { data: Row[]; error: null }) => TResult1 | PromiseLike<TResult1>)
            | null,
        ) {
          return Promise.resolve({ data: rows, error: null }).then(onfulfilled);
        },
      };

      return builder;
    },
  };

  return client as unknown as AppSupabaseClient;
}

describe("sanitizeRedirectPath", () => {
  it("allows safe internal relative paths", () => {
    expect(sanitizeRedirectPath("/")).toBe("/");
    expect(sanitizeRedirectPath("/reviews?status=open")).toBe(
      "/reviews?status=open",
    );
    expect(sanitizeRedirectPath("/settings#github")).toBe("/settings#github");
  });

  it("rejects open-redirect payloads", () => {
    expect(sanitizeRedirectPath("https://evil.example/phish")).toBe("/");
    expect(sanitizeRedirectPath("//evil.example")).toBe("/");
    expect(sanitizeRedirectPath("/\\evil.example")).toBe("/");
    expect(sanitizeRedirectPath("javascript:alert(1)")).toBe("/");
    expect(sanitizeRedirectPath("/ok\nSet-Cookie: bad=1")).toBe("/");
    expect(sanitizeRedirectPath(undefined)).toBe("/");
  });
});

describe("API authentication & tenant isolation", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it("rejects unauthenticated requests to /api/reviews and /api/reviews/:id with 401", async () => {
    vi.mocked(requireAuthenticatedUser).mockResolvedValue(null);

    const listRes = await getReviewsRoute(
      new NextRequest("http://localhost:3000/api/reviews"),
    );
    expect(listRes.status).toBe(401);

    const detailRes = await getReviewByIdRoute(
      new NextRequest(
        "http://localhost:3000/api/reviews/11111111-1111-4111-8111-111111111111",
      ),
      {
        params: Promise.resolve({
          reviewId: "11111111-1111-4111-8111-111111111111",
        }),
      },
    );
    expect(detailRes.status).toBe(401);
  });

  it("isolates dashboard reviews and review detail access by installation owner", async () => {
    const userA = "11111111-1111-4111-8111-111111111111";
    const userB = "22222222-2222-4222-8222-222222222222";
    const reviewAId = "aaaa1111-1111-4111-8111-111111111111";
    const reviewBId = "bbbb2222-2222-4222-8222-222222222222";

    const mockSupabase = createInMemorySupabase({
      github_installations: [
        { id: "inst-a", owner_user_id: userA, status: "active" },
        { id: "inst-b", owner_user_id: userB, status: "active" },
      ],
      repositories: [
        {
          id: "repo-a",
          installation_id: "inst-a",
          full_name: "alice/demo-app",
          default_branch: "main",
        },
        {
          id: "repo-b",
          installation_id: "inst-b",
          full_name: "bob/private-app",
          default_branch: "main",
        },
      ],
      pull_request_reviews: [
        {
          id: reviewAId,
          repository_id: "repo-a",
          github_pr_number: 12,
          head_sha: "abc1234",
          base_sha: "def5678",
          title: "Alice PR",
          author_login: "alice",
          status: "completed",
          policy_pack_version: "v1",
          updated_at: "2026-12-12T10:00:00Z",
        },
        {
          id: reviewBId,
          repository_id: "repo-b",
          github_pr_number: 99,
          head_sha: "999aaaa",
          base_sha: "888bbbb",
          title: "Bob Secret PR",
          author_login: "bob",
          status: "completed",
          policy_pack_version: "v1",
          updated_at: "2026-12-12T10:05:00Z",
        },
      ],
      findings: [
        { review_id: reviewAId, severity: "medium", disposition: "open" },
        { review_id: reviewBId, severity: "critical", disposition: "open" },
      ],
    });

    const aliceDashboard = await getDashboardDataForUser(mockSupabase, userA);
    expect(aliceDashboard.metrics.repositoriesConnected).toBe(1);
    expect(aliceDashboard.reviews).toHaveLength(1);
    expect(aliceDashboard.reviews[0]?.id).toBe(reviewAId);
    expect(aliceDashboard.reviews[0]?.repositoryFullName).toBe(
      "alice/demo-app",
    );

    const crossTenantLookup = await getReviewByIdForUser(
      mockSupabase,
      userA,
      reviewBId,
    );
    expect(crossTenantLookup).toBeNull();

    const ownerLookup = await getReviewByIdForUser(
      mockSupabase,
      userB,
      reviewBId,
    );
    expect(ownerLookup?.id).toBe(reviewBId);
  });
});

describe("Security boundary checks", () => {
  it("never references SUPABASE_SERVICE_ROLE_KEY or admin client in client modules", () => {
    const srcDir = path.resolve(process.cwd(), "src");
    const adminFile = fs.readFileSync(
      path.join(srcDir, "lib/supabase/admin.ts"),
      "utf8",
    );
    expect(adminFile).toContain('import "server-only"');

    const browserFile = fs.readFileSync(
      path.join(srcDir, "lib/supabase/client.ts"),
      "utf8",
    );
    expect(browserFile).not.toContain("SUPABASE_SERVICE_ROLE_KEY");

    const clientFiles: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          walk(full);
        } else if (entry.name.endsWith(".ts") || entry.name.endsWith(".tsx")) {
          const content = fs.readFileSync(full, "utf8");
          if (content.startsWith('"use client"') || content.startsWith("'use client'")) {
            clientFiles.push(full);
          }
        }
      }
    };
    walk(srcDir);

    for (const file of clientFiles) {
      const content = fs.readFileSync(file, "utf8");
      expect(content).not.toContain("SUPABASE_SERVICE_ROLE_KEY");
      expect(content).not.toContain("@/lib/supabase/admin");
    }
  });

  it("enables RLS on all 12 database tables", () => {
    const rlsSql = fs.readFileSync(
      path.resolve(process.cwd(), "supabase/migrations/0002_rls_policies.sql"),
      "utf8",
    );
    const tables = [
      "profiles",
      "github_installations",
      "repositories",
      "policy_packs",
      "policy_sources",
      "policy_chunks",
      "pull_request_reviews",
      "findings",
      "finding_citations",
      "webhook_deliveries",
      "analysis_jobs",
      "audit_events",
    ];
    for (const table of tables) {
      expect(rlsSql).toContain(
        `ALTER TABLE public.${table} ENABLE ROW LEVEL SECURITY;`,
      );
    }
  });
});
