import { describe, it, expect, vi, beforeEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import type { Octokit } from "@octokit/rest";
import {
  buildCheckRunPayload,
  CHECK_RUN_NAME,
  publishGitHubCheckRun,
} from "@/lib/github/check-runs";
import { persistReviewAnalysisResult } from "@/lib/db/persist-review";
import { processVerifiedGitHubWebhook } from "@/lib/github/webhook-handler";
import type { AppSupabaseClient } from "@/lib/db/queries";
import type { ValidatedFinding } from "@/lib/analysis/result-gate";

vi.mock("@/lib/supabase/server", () => ({
  requireAuthenticatedUser: vi.fn(),
  getAuthenticatedUser: vi.fn(),
  createSupabaseServerClient: vi.fn(),
}));

import { requireAuthenticatedUser } from "@/lib/supabase/server";
import { GET as reviewFindingsRoute } from "@/app/api/reviews/[reviewId]/findings/route";

const SAMPLE_VERIFIED_FINDING: ValidatedFinding = {
  fingerprint: "fp-1",
  title: "Potential GitHub token in changed code",
  description: "Detected potential credential literal.",
  severity: "critical",
  confidence: 90,
  category: "secret_hygiene",
  filePath: "src/config/github.ts",
  startLine: 11,
  endLine: 11,
  evidenceRedacted: 'const token = "[REDACTED:GITHUB_TOKEN]";',
  reasoningSummary: "Deterministic pattern match.",
  remediation: "Use environment variables.",
  verificationStatus: "verified",
  source: "deterministic",
  citation: {
    policyChunkId: "11111111-1111-4111-8111-111111111111",
    controlId: "AEGIS-SEC-01",
    sectionRef: "1.1",
    quotedExcerpt: "Never hardcode credentials.",
    relevanceNote: "Matched AEGIS-SEC-01 (1.1)",
  },
};

const SAMPLE_UNCERTAIN_FINDING: ValidatedFinding = {
  ...SAMPLE_VERIFIED_FINDING,
  fingerprint: "fp-2",
  title: "Possible missing auth check",
  severity: "medium",
  confidence: 45,
  verificationStatus: "uncertain",
  source: "ai",
  startLine: 20,
  endLine: 20,
};

describe("GitHub Check Run builder and idempotent publisher", () => {
  it("builds Check Run payload with dashboard link, exact head SHA, and verified-only annotations", () => {
    const built = buildCheckRunPayload({
      githubInstallationId: 42,
      repositoryFullName: "acme/demo",
      reviewId: "rev-123",
      headSha: "deadbeef1234",
      findings: [SAMPLE_VERIFIED_FINDING, SAMPLE_UNCERTAIN_FINDING],
      summary: {
        stage: "completed",
        filesAnalyzed: 2,
        excludedFilesCount: 1,
        totalAddedLines: 15,
        truncated: false,
        findingsCount: 2,
        verifiedCount: 1,
        uncertainCount: 1,
        rejectedCount: 0,
        aiAvailable: true,
        retrievalStatus: "ok",
        severityCounts: {
          critical: 1,
          high: 0,
          medium: 1,
          low: 0,
          info: 0,
        },
      },
      policyPackVersion: "1.0.0",
      appBaseUrl: "https://aegisspec.example.com/",
    });

    expect(built.detailsUrl).toBe("https://aegisspec.example.com/reviews/rev-123");
    expect(built.conclusion).toBe("action_required");
    expect(built.payload.head_sha).toBe("deadbeef1234");
    expect(built.payload.output.summary).toContain(
      "https://aegisspec.example.com/reviews/rev-123",
    );
    expect(built.payload.output.summary).toContain("does not provide legal advice");
    // Only the verified finding gets a line annotation; uncertain finding is omitted.
    expect(built.payload.output.annotations).toHaveLength(1);
    expect(built.payload.output.annotations[0]?.path).toBe("src/config/github.ts");

    const cleanBuilt = buildCheckRunPayload({
      githubInstallationId: 42,
      repositoryFullName: "acme/demo",
      reviewId: "rev-clean",
      headSha: "deadbeef1234",
      findings: [],
      summary: {
        stage: "completed",
        filesAnalyzed: 1,
        excludedFilesCount: 0,
        totalAddedLines: 5,
        truncated: false,
        findingsCount: 0,
        verifiedCount: 0,
        uncertainCount: 0,
        rejectedCount: 0,
        aiAvailable: true,
        retrievalStatus: "ok",
        severityCounts: {
          critical: 0,
          high: 0,
          medium: 0,
          low: 0,
          info: 0,
        },
      },
      policyPackVersion: "1.0.0",
      appBaseUrl: "https://aegisspec.example.com",
    });
    expect(cleanBuilt.conclusion).toBe("success");
  });

  it("creates a check run initially and updates the existing check run on retries", async () => {
    const createMock = vi.fn(async () => ({ data: { id: 501 } }));
    const updateMock = vi.fn(async () => ({ data: { id: 501 } }));
    const listMock = vi
      .fn()
      .mockResolvedValueOnce({ data: { check_runs: [] } })
      .mockResolvedValueOnce({
        data: { check_runs: [{ id: 501, name: CHECK_RUN_NAME }] },
      });

    const mockOctokit = {
      rest: {
        checks: {
          listForRef: listMock,
          create: createMock,
          update: updateMock,
        },
      },
    } as unknown as Octokit;

    const input = {
      githubInstallationId: 42,
      repositoryFullName: "acme/demo",
      reviewId: "rev-123",
      headSha: "deadbeef1234",
      findings: [SAMPLE_VERIFIED_FINDING],
      summary: {
        stage: "completed",
        filesAnalyzed: 1,
        excludedFilesCount: 0,
        totalAddedLines: 4,
        truncated: false,
        findingsCount: 1,
        verifiedCount: 1,
        uncertainCount: 0,
        rejectedCount: 0,
        aiAvailable: true,
        retrievalStatus: "ok",
        severityCounts: {
          critical: 1,
          high: 0,
          medium: 0,
          low: 0,
          info: 0,
        },
      },
      policyPackVersion: "1.0.0",
      appBaseUrl: "https://aegisspec.example.com",
    };

    const first = await publishGitHubCheckRun(input, mockOctokit);
    expect(first).toMatchObject({
      status: "published",
      action: "created",
      checkRunId: 501,
    });
    expect(createMock).toHaveBeenCalledTimes(1);

    const second = await publishGitHubCheckRun(input, mockOctokit);
    expect(second).toMatchObject({
      status: "published",
      action: "updated",
      checkRunId: 501,
    });
    expect(updateMock).toHaveBeenCalledTimes(1);
    expect(createMock).toHaveBeenCalledTimes(1);
  });
});

describe("Transactional persistence & webhook retry idempotency", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it("calls persist_review_results RPC transactionally and preserves human dispositions in SQL", async () => {
    const rpcMock = vi.fn(async () => ({ data: 1, error: null }));
    const mockAdmin = { rpc: rpcMock } as unknown as AppSupabaseClient;

    const res = await persistReviewAnalysisResult(
      mockAdmin,
      {
        reviewId: "rev-1",
        repositoryId: "repo-1",
        installationId: "inst-1",
        githubInstallationId: 42,
        repositoryFullName: "acme/demo",
        githubPrNumber: 1,
        headSha: "abc1234",
        prTitle: "Demo PR",
        normalizedDiff: {
          files: [],
          excludedFiles: [],
          totalAddedLines: 5,
          truncated: false,
        },
        deterministicFindings: [],
      },
      {
        findings: [SAMPLE_VERIFIED_FINDING],
        rejectedCount: 0,
        retrievalStatus: "ok",
        aiAvailable: true,
        repairedJson: false,
        policyPackVersion: "1.0.0",
        modelProvider: "openai",
        modelName: "gpt-4o-mini",
        promptVersion: "2026-12-v1",
      },
    );

    expect(res.persistedCount).toBe(1);
    expect(rpcMock).toHaveBeenCalledWith(
      "persist_review_results",
      expect.objectContaining({
        p_review_id: "rev-1",
        p_policy_pack_version: "1.0.0",
        p_prompt_version: "2026-12-v1",
      }),
    );

    const sql = fs.readFileSync(
      path.resolve(
        process.cwd(),
        "supabase/migrations/0006_persist_review_results.sql",
      ),
      "utf8",
    );
    expect(sql).toContain("ON CONFLICT (review_id, fingerprint) DO UPDATE");
    expect(sql).toContain("AND pc.is_approved = TRUE");
  });

  it("short-circuits webhook retries for already-completed exact head SHA", async () => {
    const tables: Record<string, Record<string, unknown>[]> = {
      webhook_deliveries: [],
      repositories: [
        { id: "repo-1", installation_id: "inst-1", github_repo_id: 1001 },
      ],
      github_installations: [
        { id: "inst-1", github_installation_id: 42, status: "active" },
      ],
      pull_request_reviews: [
        {
          id: "rev-done",
          repository_id: "repo-1",
          github_pr_number: 7,
          head_sha: "1234567890abcdef",
          status: "completed",
        },
      ],
      analysis_jobs: [],
    };

    const mockAdmin = {
      from(tableName: string) {
        const filters: Array<(r: Record<string, unknown>) => boolean> = [];
        let op: "select" | "insert" | "update" = "select";
        let payload: Record<string, unknown> = {};

        const exec = () => {
          const rows = tables[tableName] ?? [];
          if (op === "insert") {
            rows.push({ ...payload });
            return { data: [payload], error: null };
          }
          const matched = rows.filter((r) => filters.every((f) => f(r)));
          if (op === "update") {
            matched.forEach((r) => Object.assign(r, payload));
          }
          return { data: matched, error: null };
        };

        const builder = {
          select() {
            return builder;
          },
          insert(p: Record<string, unknown>) {
            op = "insert";
            payload = p;
            return builder;
          },
          update(p: Record<string, unknown>) {
            op = "update";
            payload = p;
            return builder;
          },
          eq(col: string, val: unknown) {
            filters.push((r) => r[col] === val);
            return builder;
          },
          async maybeSingle() {
            const res = exec();
            return { data: res.data[0] ?? null, error: null };
          },
          then<TResult1 = { data: unknown; error: null }>(
            onfulfilled?:
              | ((value: { data: unknown; error: null }) => TResult1 | PromiseLike<TResult1>)
              | null,
          ) {
            return Promise.resolve(exec()).then(onfulfilled);
          },
        };
        return builder;
      },
    } as unknown as AppSupabaseClient;

    const rawBody = Buffer.from(
      JSON.stringify({
        action: "synchronize",
        number: 7,
        installation: { id: 42 },
        repository: { id: 1001, full_name: "acme/demo" },
        pull_request: {
          id: 777,
          number: 7,
          title: "PR",
          head: { sha: "1234567890abcdef" },
          base: { sha: "fedcba0987654321" },
        },
      }),
    );

    const res = await processVerifiedGitHubWebhook(mockAdmin, {
      deliveryId: "deliv-new-retry",
      eventType: "pull_request",
      rawBody,
    });

    expect(res.httpStatus).toBe(200);
    expect(res.body).toEqual({
      idempotent: true,
      deliveryId: "deliv-new-retry",
      reviewId: "rev-done",
      status: "completed",
    });
    expect(tables.analysis_jobs).toHaveLength(0);
  });

  it("protects GET /api/reviews/:reviewId/findings against unauthenticated access", async () => {
    vi.mocked(requireAuthenticatedUser).mockResolvedValue(null);
    const res = await reviewFindingsRoute(
      new NextRequest(
        "http://localhost:3000/api/reviews/11111111-1111-4111-8111-111111111111/findings",
      ),
      {
        params: Promise.resolve({
          reviewId: "11111111-1111-4111-8111-111111111111",
        }),
      },
    );
    expect(res.status).toBe(401);
  });
});
