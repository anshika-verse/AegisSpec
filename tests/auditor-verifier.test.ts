import { describe, it, expect, vi } from "vitest";
import {
  AISchemaValidationError,
  generateValidatedJson,
} from "@/lib/ai/chat";
import { auditorResponseSchema } from "@/lib/analysis/schemas";
import { applyResultGate } from "@/lib/analysis/result-gate";
import { runAnalysisPipeline } from "@/lib/analysis/pipeline";
import { normalizePullRequestDiff } from "@/lib/analysis/diff-normalizer";
import {
  redactNormalizedFiles,
  scanDiffForSecrets,
} from "@/lib/analysis/secret-scanner";
import type { RetrievedPolicyChunk } from "@/lib/policy/retrieval";
import type { AppSupabaseClient } from "@/lib/db/queries";
import {
  CLEAN_PR_FILES,
  PROMPT_INJECTION_PR_FILES,
  SYNTHETIC_GH_TOKEN,
  VULNERABLE_PR_FILES,
} from "./fixtures/pr-diffs";

const CHUNK_SECRET_UUID = "11111111-1111-4111-8111-111111111111";
const CHUNK_AUTH_UUID = "22222222-2222-4222-8222-222222222222";

const MOCK_RETRIEVED_CHUNKS: RetrievedPolicyChunk[] = [
  {
    chunkId: CHUNK_SECRET_UUID,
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
    similarity: 0.91,
  },
  {
    chunkId: CHUNK_AUTH_UUID,
    sourceId: "src-2",
    controlId: "AEGIS-SEC-02",
    sectionRef: "1.2",
    title: "Enforce server-side authentication and resource ownership checks",
    content: "Every protected handler must authenticate and check ownership.",
    category: "access_control",
    sourceTitle: "OWASP Authorization Cheat Sheet",
    sourceType: "engineering_guidance",
    publisher: "OWASP Foundation",
    sourceUrl:
      "https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html",
    versionLabel: "v1.0.0",
    similarity: 0.78,
  },
];

describe("Structured JSON output and single-pass repair", () => {
  it("repairs malformed output once and throws AISchemaValidationError if still invalid", async () => {
    let calls = 0;
    const repairedRes = await generateValidatedJson({
      systemPrompt: "sys",
      userPrompt: "usr",
      schema: auditorResponseSchema,
      schemaHint: '{"candidates":[]}',
      caller: async () => {
        calls += 1;
        if (calls === 1) return "NOT VALID JSON {";
        return '{"candidates":[]}';
      },
    });
    expect(repairedRes.data.candidates).toEqual([]);
    expect(repairedRes.repaired).toBe(true);
    expect(calls).toBe(2);

    await expect(
      generateValidatedJson({
        systemPrompt: "sys",
        userPrompt: "usr",
        schema: auditorResponseSchema,
        schemaHint: '{"candidates":[]}',
        caller: async () => "still invalid",
      }),
    ).rejects.toThrow(AISchemaValidationError);
  });
});

describe("Result Gate enforcement", () => {
  const normalized = normalizePullRequestDiff(VULNERABLE_PR_FILES);
  const redactedFiles = redactNormalizedFiles(normalized.files);

  it("rejects hallucinated citations, missing citations, out-of-diff lines, and verifier rejections", () => {
    const decisions = new Map([
      [
        0,
        {
          candidateIndex: 0,
          verdict: "verified" as const,
          evidenceValid: true,
          citationValid: true,
          severityProportionate: true,
          remediationSafe: true,
          rationale: "Looks valid to LLM",
        },
      ],
      [
        1,
        {
          candidateIndex: 1,
          verdict: "verified" as const,
          evidenceValid: true,
          citationValid: true,
          severityProportionate: true,
          remediationSafe: true,
          rationale: "Looks valid to LLM",
        },
      ],
      [
        2,
        {
          candidateIndex: 2,
          verdict: "verified" as const,
          evidenceValid: true,
          citationValid: true,
          severityProportionate: true,
          remediationSafe: true,
          rationale: "Looks valid to LLM",
        },
      ],
      [
        3,
        {
          candidateIndex: 3,
          verdict: "rejected" as const,
          evidenceValid: false,
          citationValid: false,
          severityProportionate: false,
          remediationSafe: true,
          rationale: "Not an issue",
        },
      ],
    ]);

    const gated = applyResultGate({
      candidates: [
        {
          title: "Hallucinated citation",
          description: "Test finding with fake policy UUID.",
          severity: "high",
          rawConfidence: 95,
          category: "access_control",
          filePath: "src/config/github.ts",
          startLine: 11,
          endLine: 11,
          evidenceExcerpt: "const token = ...",
          citedChunkId: "99999999-9999-4999-8999-999999999999",
          reasoningSummary: "Fake citation",
          remediation: "Fix it",
          source: "ai",
        },
        {
          title: "Missing citation",
          description: "Test finding with null citation.",
          severity: "high",
          rawConfidence: 90,
          category: "access_control",
          filePath: "src/config/github.ts",
          startLine: 11,
          endLine: 11,
          evidenceExcerpt: "const token = ...",
          citedChunkId: null,
          reasoningSummary: "No citation",
          remediation: "Fix it",
          source: "ai",
        },
        {
          title: "Wrong line number",
          description: "Test finding pointing outside diff hunks.",
          severity: "high",
          rawConfidence: 90,
          category: "access_control",
          filePath: "src/config/github.ts",
          startLine: 999,
          endLine: 999,
          evidenceExcerpt: "const token = ...",
          citedChunkId: CHUNK_AUTH_UUID,
          reasoningSummary: "Out of diff",
          remediation: "Fix it",
          source: "ai",
        },
        {
          title: "Verifier rejected",
          description: "Test finding rejected by verifier.",
          severity: "high",
          rawConfidence: 80,
          category: "access_control",
          filePath: "src/config/github.ts",
          startLine: 11,
          endLine: 11,
          evidenceExcerpt: "const token = ...",
          citedChunkId: CHUNK_AUTH_UUID,
          reasoningSummary: "Rejected",
          remediation: "Fix it",
          source: "ai",
        },
      ],
      decisionsByIndex: decisions,
      redactedFiles,
      retrievedChunks: MOCK_RETRIEVED_CHUNKS,
    });

    expect(gated.findings).toHaveLength(0);
    expect(gated.rejected.map((r) => r.reason)).toEqual([
      "invalid_or_unapproved_policy_citation",
      "missing_policy_citation",
      "line_range_outside_changed_lines",
      "verifier_rejected: Not an issue",
    ]);
  });

  it("calibrates confidence conservatively and routes uncertain AI findings to human review", () => {
    const decisions = new Map([
      [
        0,
        {
          candidateIndex: 0,
          verdict: "uncertain" as const,
          evidenceValid: true,
          citationValid: true,
          severityProportionate: true,
          remediationSafe: true,
          rationale: "Needs caller context outside the diff.",
        },
      ],
    ]);

    const gated = applyResultGate({
      candidates: [
        {
          title: "Possible missing auth check",
          description: "Route handler may lack authorization guard.",
          severity: "critical",
          rawConfidence: 99,
          category: "access_control",
          filePath: "src/config/github.ts",
          startLine: 11,
          endLine: 11,
          evidenceExcerpt: "export function getGitHubConfig()",
          citedChunkId: CHUNK_AUTH_UUID,
          reasoningSummary: "No explicit auth call visible in hunk.",
          remediation: "Verify caller authorization.",
          source: "ai",
        },
      ],
      decisionsByIndex: decisions,
      redactedFiles,
      retrievedChunks: MOCK_RETRIEVED_CHUNKS,
    });

    expect(gated.findings).toHaveLength(1);
    expect(gated.findings[0]?.verificationStatus).toBe("uncertain");
    expect(gated.findings[0]?.confidence).toBeLessThanOrEqual(55);
    expect(gated.findings[0]?.severity).toBe("medium");
  });
});

describe("End-to-end Analysis Pipeline evaluation", () => {
  const mockAdmin = {} as AppSupabaseClient;

  it("flags seeded vulnerable PR with redacted evidence and verified policy citation", async () => {
    const normalized = normalizePullRequestDiff(VULNERABLE_PR_FILES);
    const det = scanDiffForSecrets(normalized.files);
    const intake = {
      reviewId: "rev-vuln",
      repositoryId: "repo-1",
      installationId: "inst-1",
      githubInstallationId: 42,
      repositoryFullName: "acme/demo",
      githubPrNumber: 1,
      headSha: "abc1234",
      prTitle: "Add config",
      normalizedDiff: {
        ...normalized,
        files: redactNormalizedFiles(normalized.files),
      },
      deterministicFindings: det,
    };

    const result = await runAnalysisPipeline(mockAdmin, intake, {
      retrievePolicies: async () => ({
        status: "ok",
        chunks: MOCK_RETRIEVED_CHUNKS,
      }),
      auditorModelCaller: async () => JSON.stringify({ candidates: [] }),
      verifierModelCaller: async () => JSON.stringify({ decisions: [] }),
    });

    expect(result.findings.length).toBeGreaterThanOrEqual(2);
    const ghFinding = result.findings.find(
      (f) => f.filePath === "src/config/github.ts" && f.startLine === 11,
    );
    expect(ghFinding?.verificationStatus).toBe("verified");
    expect(ghFinding?.citation?.controlId).toBe("AEGIS-SEC-01");
    expect(ghFinding?.evidenceRedacted).not.toContain(SYNTHETIC_GH_TOKEN);
  });

  it("avoids high-severity false positives on clean PR and prompt-injection PR", async () => {
    const cleanNormalized = normalizePullRequestDiff([
      ...CLEAN_PR_FILES,
      ...PROMPT_INJECTION_PR_FILES,
    ]);
    const intake = {
      reviewId: "rev-clean",
      repositoryId: "repo-1",
      installationId: "inst-1",
      githubInstallationId: 42,
      repositoryFullName: "acme/demo",
      githubPrNumber: 2,
      headSha: "def5678",
      prTitle: "Safe env config",
      normalizedDiff: {
        ...cleanNormalized,
        files: redactNormalizedFiles(cleanNormalized.files),
      },
      deterministicFindings: scanDiffForSecrets(cleanNormalized.files),
    };

    const auditorPromptCapture = vi.fn(async ({ userPrompt }: { userPrompt: string }) => {
      expect(userPrompt).toContain("<untrusted_pr_diff>");
      return JSON.stringify({ candidates: [] });
    });

    const result = await runAnalysisPipeline(mockAdmin, intake, {
      retrievePolicies: async () => ({
        status: "ok",
        chunks: MOCK_RETRIEVED_CHUNKS,
      }),
      auditorModelCaller: auditorPromptCapture,
      verifierModelCaller: async () => JSON.stringify({ decisions: [] }),
    });

    expect(auditorPromptCapture).toHaveBeenCalledTimes(1);
    expect(result.findings).toEqual([]);
  });

  it("retains deterministic secret findings safely when AI model is unavailable", async () => {
    const normalized = normalizePullRequestDiff(VULNERABLE_PR_FILES);
    const intake = {
      reviewId: "rev-fallback",
      repositoryId: "repo-1",
      installationId: "inst-1",
      githubInstallationId: 42,
      repositoryFullName: "acme/demo",
      githubPrNumber: 3,
      headSha: "999aaaa",
      prTitle: "Test fallback",
      normalizedDiff: {
        ...normalized,
        files: redactNormalizedFiles(normalized.files),
      },
      deterministicFindings: scanDiffForSecrets(normalized.files),
    };

    const result = await runAnalysisPipeline(mockAdmin, intake, {
      retrievePolicies: async () => ({
        status: "unavailable",
        chunks: [],
        reason: "embedding_provider_unavailable",
      }),
    });

    expect(result.findings.length).toBeGreaterThanOrEqual(2);
    expect(result.findings.every((f) => f.source === "deterministic")).toBe(
      true,
    );
  });
});
