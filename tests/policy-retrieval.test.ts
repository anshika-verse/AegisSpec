import { describe, it, expect, vi, beforeEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import {
  DEMO_POLICY_CONTROLS,
  deterministicUuid,
} from "@/lib/policy/demo-pack";
import { chunkPolicyControl } from "@/lib/policy/chunker";
import {
  EmbeddingDimensionError,
  EXPECTED_EMBEDDING_DIMENSION,
  formatPgVector,
  validateEmbeddingVector,
} from "@/lib/ai/embeddings";
import { retrieveRelevantPolicyChunks } from "@/lib/policy/retrieval";
import type { AppSupabaseClient } from "@/lib/db/queries";

vi.mock("@/lib/supabase/server", () => ({
  requireAuthenticatedUser: vi.fn(),
  getAuthenticatedUser: vi.fn(),
  createSupabaseServerClient: vi.fn(),
}));

import { requireAuthenticatedUser } from "@/lib/supabase/server";
import { GET as policiesRoute } from "@/app/api/policies/route";

function makeVector(dim = EXPECTED_EMBEDDING_DIMENSION): number[] {
  return Array.from({ length: dim }, (_, idx) => (idx % 10) * 0.01);
}

describe("Demo policy pack & deterministic chunking", () => {
  it("contains original engineering controls with no fabricated regulator quotes", () => {
    expect(DEMO_POLICY_CONTROLS.length).toBeGreaterThanOrEqual(5);
    for (const control of DEMO_POLICY_CONTROLS) {
      expect(control.controlId).toMatch(/^AEGIS-SEC-\d+$/);
      expect(control.sourceUrl).toMatch(/^https:\/\//);
      expect(control.content.toLowerCase()).not.toContain("hipaa requires");
      expect(control.content.toLowerCase()).not.toContain("gdpr article");
      expect(control.content.toLowerCase()).not.toContain("soc 2 trust");
    }
  });

  it("chunks controls deterministically with stable IDs and metadata", () => {
    const control = DEMO_POLICY_CONTROLS[0]!;
    const sourceId = deterministicUuid("test-source");
    const first = chunkPolicyControl(control, sourceId, 900);
    const second = chunkPolicyControl(control, sourceId, 900);

    expect(first).toEqual(second);
    expect(first[0]?.controlId).toBe(control.controlId);
    expect(first[0]?.sectionRef).toBe(control.sectionRef);

    const multi = chunkPolicyControl(control, sourceId, 160);
    expect(multi.length).toBeGreaterThan(1);
    expect(multi[0]?.sectionRef).toBe(`${control.sectionRef}.1`);
    expect(multi[1]?.sectionRef).toBe(`${control.sectionRef}.2`);
  });
});

describe("Embedding validation & pgvector retrieval", () => {
  it("validates 1536-dim vectors and rejects dimension mismatches", () => {
    const valid = makeVector(1536);
    expect(validateEmbeddingVector(valid)).toHaveLength(1536);
    expect(formatPgVector(valid).startsWith("[")).toBe(true);

    expect(() => validateEmbeddingVector(makeVector(768))).toThrow(
      EmbeddingDimensionError,
    );
  });

  it("retrieves approved chunks with resolvable citations and category filters", async () => {
    const rpcMock = vi.fn(async () => ({
      data: [
        {
          chunk_id: "chunk-1",
          source_id: "src-1",
          control_id: "AEGIS-SEC-01",
          section_ref: "1.1",
          title: "Prohibit hardcoded credentials",
          content: "Never hardcode credentials.",
          category: "secret_hygiene",
          source_title: "AegisSpec Secure Engineering Baseline",
          source_type: "internal",
          publisher: "AegisSpec Engineering",
          source_url: "https://cheatsheetseries.owasp.org/cheatsheets/Secrets_Management_Cheat_Sheet.html",
          version_label: "v1.0.0",
          similarity: 0.89,
        },
      ],
      error: null,
    }));

    const mockSupabase = { rpc: rpcMock } as unknown as AppSupabaseClient;
    const res = await retrieveRelevantPolicyChunks(
      mockSupabase,
      {
        queryText: "hardcoded github token",
        categories: ["secret_hygiene"],
        threshold: 0.4,
        limit: 4,
      },
      async () => ({
        embedding: makeVector(1536),
        model: "text-embedding-3-small",
      }),
    );

    expect(res.status).toBe("ok");
    expect(res.chunks).toHaveLength(1);
    expect(res.chunks[0]?.controlId).toBe("AEGIS-SEC-01");
    expect(res.chunks[0]?.sectionRef).toBe("1.1");
    expect(rpcMock).toHaveBeenCalledWith(
      "match_approved_policy_chunks",
      expect.objectContaining({
        filter_categories: ["secret_hygiene"],
        match_threshold: 0.4,
        match_count: 4,
        expected_embedding_model: "text-embedding-3-small",
      }),
    );
  });

  it("handles empty retrieval and embedding dimension mismatch safely without fabricating citations", async () => {
    const emptySupabase = {
      rpc: vi.fn(async () => ({ data: [], error: null })),
    } as unknown as AppSupabaseClient;

    const emptyRes = await retrieveRelevantPolicyChunks(
      emptySupabase,
      { queryText: "unrelated css spacing" },
      async () => ({
        embedding: makeVector(1536),
        model: "text-embedding-3-small",
      }),
    );
    expect(emptyRes).toEqual({ status: "empty", chunks: [] });

    const mismatchRes = await retrieveRelevantPolicyChunks(
      emptySupabase,
      { queryText: "secret token" },
      async () => ({
        embedding: makeVector(768),
        model: "wrong-dim-model",
      }),
    );
    expect(mismatchRes).toEqual({
      status: "unavailable",
      chunks: [],
      reason: "embedding_dimension_mismatch",
    });
  });

  it("enforces approved-only filtering inside match_approved_policy_chunks SQL", () => {
    const sql = fs.readFileSync(
      path.resolve(
        process.cwd(),
        "supabase/migrations/0005_policy_vector_retrieval.sql",
      ),
      "utf8",
    );
    expect(sql).toContain("pp.status = 'approved'");
    expect(sql).toContain("pc.is_approved = TRUE");
  });
});

describe("GET /api/policies", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it("rejects unauthenticated requests with 401 and invalid category with 400", async () => {
    vi.mocked(requireAuthenticatedUser).mockResolvedValue(null);
    const unauthRes = await policiesRoute(
      new NextRequest("http://localhost:3000/api/policies"),
    );
    expect(unauthRes.status).toBe(401);

    vi.mocked(requireAuthenticatedUser).mockResolvedValue({
      user: { id: "user-1" } as never,
      supabase: {} as never,
    });
    const invalidRes = await policiesRoute(
      new NextRequest("http://localhost:3000/api/policies?category=invalid_cat"),
    );
    expect(invalidRes.status).toBe(400);
  });
});
