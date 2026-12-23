import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import crypto from "node:crypto";
import { NextRequest } from "next/server";
import { verifyGitHubWebhookSignature } from "@/lib/github/webhook";
import { computeRetryDelayMs, MAX_JOB_ATTEMPTS } from "@/lib/queue/jobs";
import {
  JobProcessingError,
  processClaimedJob,
} from "@/lib/worker/runner";
import type { AppSupabaseClient } from "@/lib/db/queries";

vi.mock("@/lib/supabase/admin", () => ({
  createSupabaseAdminClient: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  requireAuthenticatedUser: vi.fn(),
  getAuthenticatedUser: vi.fn(),
  createSupabaseServerClient: vi.fn(),
}));

vi.mock("@/lib/db/queries", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/db/queries")>();
  return {
    ...actual,
    getReviewByIdForUser: vi.fn(),
  };
});

import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { requireAuthenticatedUser } from "@/lib/supabase/server";
import { getReviewByIdForUser } from "@/lib/db/queries";
import { POST as webhookRoute } from "@/app/api/webhooks/github/route";
import { POST as workerRunRoute } from "@/app/api/worker/run/route";
import { POST as retryRoute } from "@/app/api/reviews/[reviewId]/retry/route";

type Row = Record<string, unknown>;

function signBody(body: string, secret: string): string {
  const digest = crypto.createHmac("sha256", secret).update(body).digest("hex");
  return `sha256=${digest}`;
}

function createStatefulMockAdmin(seed?: Partial<Record<string, Row[]>>) {
  const tables: Record<string, Row[]> = {
    webhook_deliveries: [],
    github_installations: [],
    repositories: [],
    pull_request_reviews: [],
    analysis_jobs: [],
    audit_events: [],
    ...seed,
  };

  let seq = 1;
  const nextId = () => `00000000-0000-4000-8000-${String(seq++).padStart(12, "0")}`;

  const client = {
    tables,
    rpc: vi.fn(async () => ({ data: [], error: null })),
    from(tableName: string) {
      const state = {
        filters: [] as Array<(r: Row) => boolean>,
        op: "select" as "select" | "insert" | "update" | "upsert",
        payload: null as Row | Row[] | null,
        conflictCols: [] as string[],
      };

      const applyFilters = (rows: Row[]) =>
        rows.filter((r) => state.filters.every((fn) => fn(r)));

      const exec = (): { data: Row[] | Row | null; error: { code?: string } | null } => {
        const list = tables[tableName] ?? (tables[tableName] = []);

        if (state.op === "select") {
          return { data: applyFilters(list), error: null };
        }

        if (state.op === "insert") {
          const item = { ...(state.payload as Row) };
          if (!item.id) item.id = nextId();

          if (
            tableName === "webhook_deliveries" &&
            list.some(
              (existing) =>
                existing.github_delivery_id === item.github_delivery_id,
            )
          ) {
            return { data: null, error: { code: "23505" } };
          }

          if (
            tableName === "analysis_jobs" &&
            list.some(
              (existing) =>
                existing.review_id === item.review_id &&
                (existing.status === "queued" || existing.status === "running"),
            )
          ) {
            return { data: null, error: { code: "23505" } };
          }

          list.push(item);
          return { data: [item], error: null };
        }

        if (state.op === "upsert") {
          const item = { ...(state.payload as Row) };
          const idx = list.findIndex((existing) =>
            state.conflictCols.every((col) => existing[col] === item[col]),
          );
          if (idx >= 0) {
            list[idx] = { ...list[idx], ...item };
            return { data: [list[idx]!], error: null };
          }
          if (!item.id) item.id = nextId();
          list.push(item);
          return { data: [item], error: null };
        }

        if (state.op === "update") {
          const matched = applyFilters(list);
          for (const row of matched) {
            Object.assign(row, state.payload as Row);
          }
          return { data: matched, error: null };
        }

        return { data: null, error: null };
      };

      const builder = {
        select() {
          return builder;
        },
        insert(payload: Row) {
          state.op = "insert";
          state.payload = payload;
          return builder;
        },
        upsert(payload: Row, opts?: { onConflict?: string }) {
          state.op = "upsert";
          state.payload = payload;
          state.conflictCols = (opts?.onConflict ?? "").split(",").filter(Boolean);
          return builder;
        },
        update(payload: Row) {
          state.op = "update";
          state.payload = payload;
          return builder;
        },
        eq(col: string, val: unknown) {
          state.filters.push((r) => r[col] === val);
          return builder;
        },
        in(col: string, vals: unknown[]) {
          state.filters.push((r) => vals.includes(r[col]));
          return builder;
        },
        async single() {
          const res = exec();
          const row = Array.isArray(res.data) ? res.data[0] ?? null : res.data;
          return { data: row, error: res.error };
        },
        async maybeSingle() {
          const res = exec();
          const row = Array.isArray(res.data) ? res.data[0] ?? null : res.data;
          return { data: row, error: res.error };
        },
        then<TResult1 = { data: Row[] | null; error: { code?: string } | null }>(
          onfulfilled?:
            | ((value: {
                data: Row[] | null;
                error: { code?: string } | null;
              }) => TResult1 | PromiseLike<TResult1>)
            | null,
        ) {
          const res = exec();
          const arr = Array.isArray(res.data)
            ? res.data
            : res.data
              ? [res.data]
              : null;
          return Promise.resolve({ data: arr, error: res.error }).then(
            onfulfilled,
          );
        },
      };

      return builder;
    },
  };

  return client;
}

describe("verifyGitHubWebhookSignature", () => {
  it("validates exact raw-body HMAC-SHA256 signatures and rejects tampering", () => {
    const secret = "webhook-secret-test-value";
    const rawBody = '{"action":"opened","number":1}';
    const validSig = signBody(rawBody, secret);

    expect(verifyGitHubWebhookSignature(rawBody, validSig, secret)).toBe(true);
    expect(
      verifyGitHubWebhookSignature(
        '{"action": "opened", "number": 1}',
        validSig,
        secret,
      ),
    ).toBe(false);
    expect(verifyGitHubWebhookSignature(rawBody, "sha256=deadbeef", secret)).toBe(
      false,
    );
    expect(verifyGitHubWebhookSignature(rawBody, undefined, secret)).toBe(false);
    expect(verifyGitHubWebhookSignature(rawBody, validSig, "")).toBe(false);
  });
});

describe("POST /api/webhooks/github", () => {
  const originalSecret = process.env.GITHUB_WEBHOOK_SECRET;

  beforeEach(() => {
    vi.resetAllMocks();
    process.env.GITHUB_WEBHOOK_SECRET = "test-webhook-secret-1234";
  });

  afterEach(() => {
    process.env.GITHUB_WEBHOOK_SECRET = originalSecret;
  });

  it("rejects invalid signature with 401 before touching database", async () => {
    const req = new NextRequest("http://localhost:3000/api/webhooks/github", {
      method: "POST",
      body: JSON.stringify({ action: "opened" }),
      headers: {
        "x-hub-signature-256": "sha256=" + "0".repeat(64),
        "x-github-delivery": "deliv-1",
        "x-github-event": "pull_request",
      },
    });

    const res = await webhookRoute(req);
    expect(res.status).toBe(401);
    expect(createSupabaseAdminClient).not.toHaveBeenCalled();
  });

  it("queues one review and one job for valid PR event, and ignores duplicate delivery", async () => {
    const mockAdmin = createStatefulMockAdmin({
      github_installations: [
        { id: "inst-1", github_installation_id: 42, status: "active" },
      ],
      repositories: [
        { id: "repo-1", installation_id: "inst-1", github_repo_id: 1001 },
      ],
    });
    vi.mocked(createSupabaseAdminClient).mockReturnValue(mockAdmin as never);

    const payload = JSON.stringify({
      action: "opened",
      number: 7,
      installation: { id: 42 },
      repository: { id: 1001, full_name: "acme/demo" },
      pull_request: {
        id: 777,
        number: 7,
        title: "Add synthetic fixture",
        user: { login: "dev" },
        head: { sha: "1234567890abcdef" },
        base: { sha: "fedcba0987654321" },
      },
    });
    const sig = signBody(payload, "test-webhook-secret-1234");

    const firstReq = new NextRequest(
      "http://localhost:3000/api/webhooks/github",
      {
        method: "POST",
        body: payload,
        headers: {
          "x-hub-signature-256": sig,
          "x-github-delivery": "deliv-abc",
          "x-github-event": "pull_request",
        },
      },
    );

    const firstRes = await webhookRoute(firstReq);
    expect(firstRes.status).toBe(202);
    expect(mockAdmin.tables.pull_request_reviews).toHaveLength(1);
    expect(mockAdmin.tables.analysis_jobs).toHaveLength(1);
    expect(mockAdmin.tables.audit_events).toHaveLength(1);

    // Replay the exact same delivery ID
    const dupReq = new NextRequest(
      "http://localhost:3000/api/webhooks/github",
      {
        method: "POST",
        body: payload,
        headers: {
          "x-hub-signature-256": sig,
          "x-github-delivery": "deliv-abc",
          "x-github-event": "pull_request",
        },
      },
    );

    const dupRes = await webhookRoute(dupReq);
    expect(dupRes.status).toBe(200);
    const dupJson = (await dupRes.json()) as { data: { duplicate: boolean } };
    expect(dupJson.data.duplicate).toBe(true);
    expect(mockAdmin.tables.analysis_jobs).toHaveLength(1);
  });

  it("ignores unsupported webhook events safely with 200", async () => {
    const mockAdmin = createStatefulMockAdmin();
    vi.mocked(createSupabaseAdminClient).mockReturnValue(mockAdmin as never);

    const payload = JSON.stringify({ zen: "Keep it logically awesome." });
    const sig = signBody(payload, "test-webhook-secret-1234");

    const req = new NextRequest("http://localhost:3000/api/webhooks/github", {
      method: "POST",
      body: payload,
      headers: {
        "x-hub-signature-256": sig,
        "x-github-delivery": "deliv-ping",
        "x-github-event": "ping",
      },
    });

    const res = await webhookRoute(req);
    expect(res.status).toBe(200);
    const json = (await res.json()) as { data: { ignored: boolean } };
    expect(json.data.ignored).toBe(true);
    expect(mockAdmin.tables.analysis_jobs).toHaveLength(0);
  });
});

describe("Job retry, backoff, worker, and review retry endpoint", () => {
  const originalWorkerSecret = process.env.WORKER_SECRET;

  beforeEach(() => {
    vi.resetAllMocks();
    process.env.WORKER_SECRET = "worker-secret-at-least-16-chars";
  });

  afterEach(() => {
    process.env.WORKER_SECRET = originalWorkerSecret;
  });

  it("computes bounded exponential backoff with jitter", () => {
    expect(computeRetryDelayMs(1, 0)).toBe(5000);
    expect(computeRetryDelayMs(2, 0)).toBe(10000);
    expect(computeRetryDelayMs(2, 1)).toBe(12500);
    expect(computeRetryDelayMs(10, 0)).toBe(60000);
  });

  it("transitions transient failures to failed and max-attempt/permanent failures to dead_letter", async () => {
    const mockAdmin = createStatefulMockAdmin({
      pull_request_reviews: [{ id: "rev-1", status: "queued" }],
      analysis_jobs: [
        {
          id: "job-1",
          review_id: "rev-1",
          status: "running",
          attempt_count: 1,
          available_at: new Date().toISOString(),
          locked_at: new Date().toISOString(),
          locked_by: "w1",
          last_error_safe: null,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        },
      ],
    });

    const transientOutcome = await processClaimedJob(
      mockAdmin as unknown as AppSupabaseClient,
      mockAdmin.tables.analysis_jobs![0] as never,
      async () => {
        throw new JobProcessingError("GITHUB_429", "Rate limited", true);
      },
    );
    expect(transientOutcome.finalStatus).toBe("failed");

    const deadLetterOutcome = await processClaimedJob(
      mockAdmin as unknown as AppSupabaseClient,
      {
        ...(mockAdmin.tables.analysis_jobs![0] as Record<string, unknown>),
        attempt_count: MAX_JOB_ATTEMPTS,
      } as never,
      async () => {
        throw new JobProcessingError("GITHUB_429", "Still failing", true);
      },
    );
    expect(deadLetterOutcome.finalStatus).toBe("dead_letter");
    expect(mockAdmin.tables.pull_request_reviews?.[0]?.status).toBe("failed");
  });

  it("protects POST /api/worker/run with WORKER_SECRET", async () => {
    const unauthRes = await workerRunRoute(
      new NextRequest("http://localhost:3000/api/worker/run", {
        method: "POST",
      }),
    );
    expect(unauthRes.status).toBe(401);

    const mockAdmin = createStatefulMockAdmin();
    vi.mocked(createSupabaseAdminClient).mockReturnValue(mockAdmin as never);

    const authRes = await workerRunRoute(
      new NextRequest("http://localhost:3000/api/worker/run", {
        method: "POST",
        headers: {
          authorization: "Bearer worker-secret-at-least-16-chars",
        },
      }),
    );
    expect(authRes.status).toBe(200);
  });

  it("rate-limits rapid retries and prevents duplicate queued jobs on POST /api/reviews/:id/retry", async () => {
    const userId = "11111111-1111-4111-8111-111111111111";
    const reviewId = "22222222-2222-4222-8222-222222222222";

    vi.mocked(requireAuthenticatedUser).mockResolvedValue({
      user: { id: userId } as never,
      supabase: {} as never,
    });

    vi.mocked(getReviewByIdForUser).mockResolvedValue({
      id: reviewId,
      repositoryId: "repo-1",
      repositoryFullName: "acme/demo",
      githubPrNumber: 1,
      headSha: "abc1234",
      baseSha: "def5678",
      title: "Test PR",
      authorLogin: "dev",
      status: "failed",
      policyPackVersion: null,
      errorCode: "TEST_ERR",
      errorMessageSafe: "Test failure",
      updatedAt: new Date().toISOString(),
    });

    const tooSoonRes = await retryRoute(
      new NextRequest(`http://localhost:3000/api/reviews/${reviewId}/retry`, {
        method: "POST",
      }),
      { params: Promise.resolve({ reviewId }) },
    );
    expect(tooSoonRes.status).toBe(429);

    // Eligible after cooldown
    vi.mocked(getReviewByIdForUser).mockResolvedValue({
      id: reviewId,
      repositoryId: "repo-1",
      repositoryFullName: "acme/demo",
      githubPrNumber: 1,
      headSha: "abc1234",
      baseSha: "def5678",
      title: "Test PR",
      authorLogin: "dev",
      status: "failed",
      policyPackVersion: null,
      errorCode: "TEST_ERR",
      errorMessageSafe: "Test failure",
      updatedAt: new Date(Date.now() - 120_000).toISOString(),
    });

    const mockAdmin = createStatefulMockAdmin({
      pull_request_reviews: [{ id: reviewId, status: "failed" }],
    });
    vi.mocked(createSupabaseAdminClient).mockReturnValue(mockAdmin as never);

    const okRes = await retryRoute(
      new NextRequest(`http://localhost:3000/api/reviews/${reviewId}/retry`, {
        method: "POST",
      }),
      { params: Promise.resolve({ reviewId }) },
    );
    expect(okRes.status).toBe(202);
    expect(mockAdmin.tables.analysis_jobs).toHaveLength(1);

    // Second immediate attempt hits active job conflict
    const dupRes = await retryRoute(
      new NextRequest(`http://localhost:3000/api/reviews/${reviewId}/retry`, {
        method: "POST",
      }),
      { params: Promise.resolve({ reviewId }) },
    );
    expect(dupRes.status).toBe(409);
  });
});
