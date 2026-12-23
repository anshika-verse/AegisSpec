import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import { fetchWithRetry } from "@/lib/http/retry";
import { resetRateLimitsForTests } from "@/lib/api/rate-limit";
import { normalizePullRequestDiff } from "@/lib/analysis/diff-normalizer";
import {
  redactNormalizedFiles,
  scanDiffForSecrets,
} from "@/lib/analysis/secret-scanner";
import { runAnalysisPipeline } from "@/lib/analysis/pipeline";
import { buildCheckRunPayload } from "@/lib/github/check-runs";
import { buildRemediationProposal } from "@/lib/analysis/remediation-proposal";
import { ingestAndScanPullRequest } from "@/lib/analysis/intake";
import { JobProcessingError } from "@/lib/worker/runner";
import type { AppSupabaseClient } from "@/lib/db/queries";
import type { RetrievedPolicyChunk } from "@/lib/policy/retrieval";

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
import { GET as healthRoute } from "@/app/api/health/route";
import { POST as syncReposRoute } from "@/app/api/repositories/sync/route";

const DEMO_SECRET_CHUNK: RetrievedPolicyChunk = {
  chunkId: "11111111-1111-4111-8111-111111111111",
  sourceId: "src-1",
  controlId: "AEGIS-SEC-01",
  sectionRef: "1.1",
  title: "Prohibit hardcoded credentials and API tokens in source code",
  content: "Credentials must never be hardcoded in source files.",
  category: "secret_hygiene",
  sourceTitle: "AegisSpec Secure Engineering Baseline",
  sourceType: "internal",
  publisher: "AegisSpec Engineering",
  sourceUrl:
    "https://cheatsheetseries.owasp.org/cheatsheets/Secrets_Management_Cheat_Sheet.html",
  versionLabel: "v1.0.0",
  similarity: 0.9,
};

describe("End-to-end synthetic demo PR flow", () => {
  it("flags demo/vulnerable-pr/config.ts with redacted evidence, citation, Check Run, and suggestion-only patch", async () => {
    const vulnerableSource = fs.readFileSync(
      path.resolve(process.cwd(), "demo/vulnerable-pr/config.ts"),
      "utf8",
    );
    const patch = [
      "@@ -0,0 +1,8 @@",
      ...vulnerableSource.split(/\r?\n/).map((line) => `+${line}`),
    ].join("\n");

    const normalized = normalizePullRequestDiff([
      {
        filename: "demo/vulnerable-pr/config.ts",
        status: "added",
        additions: 8,
        deletions: 0,
        patch,
      },
    ]);

    const deterministic = scanDiffForSecrets(normalized.files);
    expect(deterministic).toHaveLength(1);

    const pipeline = await runAnalysisPipeline(
      {} as AppSupabaseClient,
      {
        reviewId: "rev-demo-vuln",
        repositoryId: "repo-demo",
        installationId: "inst-demo",
        githubInstallationId: 42,
        repositoryFullName: "acme/aegisspec-demo-repo",
        githubPrNumber: 1,
        headSha: "1111222233334444",
        prTitle: "Demo vulnerable PR",
        normalizedDiff: {
          ...normalized,
          files: redactNormalizedFiles(normalized.files),
        },
        deterministicFindings: deterministic,
      },
      {
        retrievePolicies: async () => ({
          status: "ok",
          chunks: [DEMO_SECRET_CHUNK],
        }),
        auditorModelCaller: async () => JSON.stringify({ candidates: [] }),
        verifierModelCaller: async () => JSON.stringify({ decisions: [] }),
      },
    );

    expect(pipeline.findings).toHaveLength(1);
    const finding = pipeline.findings[0]!;
    expect(finding.evidenceRedacted).not.toContain(
      "demo-synthetic-hardcoded-key-123456",
    );
    expect(finding.citation?.controlId).toBe("AEGIS-SEC-01");

    const check = buildCheckRunPayload({
      githubInstallationId: 42,
      repositoryFullName: "acme/aegisspec-demo-repo",
      reviewId: "rev-demo-vuln",
      headSha: "1111222233334444",
      findings: pipeline.findings,
      summary: {
        stage: "completed",
        filesAnalyzed: 1,
        excludedFilesCount: 0,
        totalAddedLines: 8,
        truncated: false,
        findingsCount: 1,
        verifiedCount: 1,
        uncertainCount: 0,
        rejectedCount: 0,
        aiAvailable: true,
        retrievalStatus: "ok",
        severityCounts: {
          critical: 0,
          high: 0,
          medium: 1,
          low: 0,
          info: 0,
        },
      },
      policyPackVersion: "1.0.0",
      appBaseUrl: "https://aegisspec.example.com",
    });
    expect(check.conclusion).toBe("neutral");
    expect(check.payload.output.summary).toContain(
      "https://aegisspec.example.com/reviews/rev-demo-vuln",
    );

    const proposal = buildRemediationProposal({
      category: finding.category,
      filePath: finding.filePath,
      startLine: finding.startLine,
      endLine: finding.endLine,
      evidenceRedacted: finding.evidenceRedacted,
    });
    expect(proposal.supported).toBe(true);
    expect(proposal.autoApplySupported).toBe(false);
    if (proposal.supported) {
      expect(proposal.afterSnippet).toBe(
        'const api_key = process.env.API_KEY ?? "";',
      );
    }
  });

  it("passes demo/clean-pr/env.ts with zero findings", async () => {
    const cleanSource = fs.readFileSync(
      path.resolve(process.cwd(), "demo/clean-pr/env.ts"),
      "utf8",
    );
    const patch = [
      "@@ -0,0 +1,8 @@",
      ...cleanSource.split(/\r?\n/).map((line) => `+${line}`),
    ].join("\n");

    const normalized = normalizePullRequestDiff([
      {
        filename: "demo/clean-pr/env.ts",
        status: "added",
        additions: 8,
        deletions: 0,
        patch,
      },
    ]);

    const pipeline = await runAnalysisPipeline(
      {} as AppSupabaseClient,
      {
        reviewId: "rev-demo-clean",
        repositoryId: "repo-demo",
        installationId: "inst-demo",
        githubInstallationId: 42,
        repositoryFullName: "acme/aegisspec-demo-repo",
        githubPrNumber: 2,
        headSha: "5555666677778888",
        prTitle: "Demo clean PR",
        normalizedDiff: {
          ...normalized,
          files: redactNormalizedFiles(normalized.files),
        },
        deterministicFindings: scanDiffForSecrets(normalized.files),
      },
      {
        retrievePolicies: async () => ({
          status: "ok",
          chunks: [DEMO_SECRET_CHUNK],
        }),
        auditorModelCaller: async () => JSON.stringify({ candidates: [] }),
        verifierModelCaller: async () => JSON.stringify({ decisions: [] }),
      },
    );

    expect(pipeline.findings).toEqual([]);
  });
});

describe("Failure simulations, retries, and rate limits", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    vi.resetAllMocks();
    resetRateLimitsForTests();
    process.env = { ...originalEnv };
  });

  afterEach(() => {
    process.env = originalEnv;
    vi.unstubAllGlobals();
  });

  it("retries transient 429 responses boundedly and never retries 401", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response("rate limited", { status: 429 }))
      .mockResolvedValueOnce(new Response("ok", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    const okRes = await fetchWithRetry(
      "https://api.example.test",
      { method: "POST" },
      { maxRetries: 2, baseDelayMs: 1 },
    );
    expect(okRes.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    const authFailMock = vi
      .fn()
      .mockResolvedValue(new Response("unauthorized", { status: 401 }));
    vi.stubGlobal("fetch", authFailMock);

    const unauthRes = await fetchWithRetry(
      "https://api.example.test",
      { method: "POST" },
      { maxRetries: 2, baseDelayMs: 1 },
    );
    expect(unauthRes.status).toBe(401);
    expect(authFailMock).toHaveBeenCalledTimes(1);
  });

  it("reports degraded 503 on /api/health?probe=1 when DB connectivity fails", async () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "secret-service-key-do-not-leak";

    vi.mocked(createSupabaseAdminClient).mockReturnValue({
      from: () => ({
        select: () => ({
          limit: async () => ({ data: null, error: new Error("DB down") }),
        }),
      }),
    } as never);

    const res = await healthRoute(
      new NextRequest("http://localhost:3000/api/health?probe=1"),
    );
    expect(res.status).toBe(503);
    const text = await res.text();
    expect(text).not.toContain("secret-service-key-do-not-leak");
    const json = JSON.parse(text) as {
      data: { status: string; connectivity: { database: string } };
    };
    expect(json.data.status).toBe("degraded");
    expect(json.data.connectivity.database).toBe("unreachable");
  });

  it("rejects inactive GitHub installations non-retryably during diff intake", async () => {
    const tables: Record<string, Record<string, unknown>[]> = {
      pull_request_reviews: [
        {
          id: "rev-1",
          repository_id: "repo-1",
          github_pr_number: 1,
          head_sha: "abc",
          title: "PR",
        },
      ],
      repositories: [
        { id: "repo-1", installation_id: "inst-1", full_name: "acme/demo" },
      ],
      github_installations: [
        { id: "inst-1", github_installation_id: 42, status: "removed" },
      ],
    };

    const mockAdmin = {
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
          async maybeSingle() {
            return { data: rows[0] ?? null, error: null };
          },
        };
        return builder;
      },
    } as unknown as AppSupabaseClient;

    await expect(ingestAndScanPullRequest(mockAdmin, "rev-1")).rejects.toThrow(
      JobProcessingError,
    );
  });

  it("enforces rate limiting on repository sync mutations", async () => {
    vi.mocked(requireAuthenticatedUser).mockResolvedValue({
      user: { id: "user-rate-test" } as never,
      supabase: {
        from: () => ({
          select: () => ({
            eq: () => ({
              neq: () => ({
                order: async () => ({ data: [], error: null }),
              }),
            }),
          }),
        }),
      } as never,
    });

    for (let i = 0; i < 10; i++) {
      const ok = await syncReposRoute();
      expect(ok.status).toBe(200);
    }

    const limited = await syncReposRoute();
    expect(limited.status).toBe(429);
  });
});
