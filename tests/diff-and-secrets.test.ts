import { describe, it, expect } from "vitest";
import {
  isLineRangeInChangedDiff,
  normalizePullRequestDiff,
  parseUnifiedPatchLines,
} from "@/lib/analysis/diff-normalizer";
import {
  redactNormalizedFiles,
  redactSecrets,
  scanDiffForSecrets,
} from "@/lib/analysis/secret-scanner";
import { ingestAndScanPullRequest } from "@/lib/analysis/intake";
import type { AppSupabaseClient } from "@/lib/db/queries";
import {
  CLEAN_PR_FILES,
  PROMPT_INJECTION_PR_FILES,
  SYNTHETIC_GH_TOKEN,
  SYNTHETIC_STRIPE_TEST,
  VULNERABLE_PR_FILES,
} from "./fixtures/pr-diffs";

describe("Diff normalization and patch line mapping", () => {
  it("normalizes exact new-file line numbers across context and deletions", () => {
    const patch = [
      "@@ -10,4 +10,5 @@ function demo() {",
      "   const a = 1;",
      "-  const b = 2;",
      "+  const b = 3;",
      "+  const c = 4;",
      "   return a + b + c;",
      " }",
    ].join("\n");

    const parsed = parseUnifiedPatchLines(patch);
    expect(parsed.addedLines).toEqual([
      { lineNumber: 11, content: "  const b = 3;" },
      { lineNumber: 12, content: "  const c = 4;" },
    ]);
    expect(parsed.changedLineRanges).toEqual([{ start: 11, end: 12 }]);
    expect(isLineRangeInChangedDiff(parsed.changedLineRanges, 11, 12)).toBe(true);
    expect(isLineRangeInChangedDiff(parsed.changedLineRanges, 5, 9)).toBe(false);
  });

  it("handles malformed patch headers safely without crashing", () => {
    const malformed = "@@ invalid-hunk @@\n+const x = 1;\nnot a diff";
    const parsed = parseUnifiedPatchLines(malformed);
    expect(parsed.addedLines).toEqual([]);
    expect(parsed.changedLineRanges).toEqual([]);
  });

  it("excludes binary/vendor/lockfiles and enforces size limits", () => {
    const res = normalizePullRequestDiff(
      [
        ...VULNERABLE_PR_FILES,
        {
          filename: "node_modules/pkg/index.js",
          status: "added",
          additions: 1,
          deletions: 0,
          patch: "@@ -0,0 +1,1 @@\n+module.exports = 1;",
        },
        {
          filename: "src/huge.ts",
          status: "added",
          additions: 1,
          deletions: 0,
          patch: `@@ -0,0 +1,1 @@\n+const s = "${"a".repeat(2000)}";`,
        },
      ],
      {
        maxFiles: 2,
        maxPatchCharsPerFile: 500,
        maxTotalPatchChars: 1000,
      },
    );

    expect(res.files.map((f) => f.filename)).toEqual([
      "src/config/github.ts",
      "src/huge.ts",
    ]);
    expect(res.truncated).toBe(true);
    expect(res.excludedFiles).toEqual([
      { filename: "package-lock.json", reason: "vendor_or_generated" },
      { filename: "assets/logo.png", reason: "binary_or_missing_patch" },
      { filename: "node_modules/pkg/index.js", reason: "vendor_or_generated" },
    ]);
  });
});

describe("Deterministic secret scanning and redaction", () => {
  it("detects synthetic tokens, generates stable fingerprints, and redacts secrets completely", () => {
    const normalized = normalizePullRequestDiff(VULNERABLE_PR_FILES);
    const findingsFirst = scanDiffForSecrets(normalized.files);
    const findingsSecond = scanDiffForSecrets(normalized.files);

    expect(findingsFirst.length).toBeGreaterThanOrEqual(2);
    expect(findingsFirst.map((f) => f.fingerprint)).toEqual(
      findingsSecond.map((f) => f.fingerprint),
    );

    const ghFinding = findingsFirst.find((f) => f.ruleId === "SEC-GH-TOKEN");
    expect(ghFinding).toBeDefined();
    expect(ghFinding?.filePath).toBe("src/config/github.ts");
    expect(ghFinding?.startLine).toBe(11);
    expect(ghFinding?.evidenceRedacted).not.toContain(SYNTHETIC_GH_TOKEN);
    expect(ghFinding?.evidenceRedacted).toContain("[REDACTED:GITHUB_TOKEN]");

    const redactedFiles = redactNormalizedFiles(normalized.files);
    const serialized = JSON.stringify(redactedFiles);
    expect(serialized).not.toContain(SYNTHETIC_GH_TOKEN);
    expect(serialized).not.toContain(SYNTHETIC_STRIPE_TEST);
  });

  it("avoids false positives on env lookups and benign placeholders", () => {
    const normalized = normalizePullRequestDiff(CLEAN_PR_FILES);
    const findings = scanDiffForSecrets(normalized.files);
    expect(findings).toEqual([]);
    expect(redactSecrets('const password = "changeme";')).toContain("changeme");
  });

  it("ingests seeded PR diff without executing PR code and returns redacted diff", async () => {
    const tables: Record<string, Record<string, unknown>[]> = {
      pull_request_reviews: [
        {
          id: "rev-1",
          repository_id: "repo-1",
          github_pr_number: 5,
          head_sha: "abc1234",
          title: "Seeded PR",
        },
      ],
      repositories: [
        {
          id: "repo-1",
          installation_id: "inst-1",
          full_name: "acme/demo-repo",
        },
      ],
      github_installations: [
        {
          id: "inst-1",
          github_installation_id: 42,
          status: "active",
        },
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

    const intake = await ingestAndScanPullRequest(
      mockAdmin,
      "rev-1",
      async () => [...VULNERABLE_PR_FILES, ...PROMPT_INJECTION_PR_FILES],
    );

    expect(intake.deterministicFindings.length).toBeGreaterThanOrEqual(2);
    expect(intake.normalizedDiff.files).toHaveLength(2);
    expect(JSON.stringify(intake.normalizedDiff)).not.toContain(
      SYNTHETIC_GH_TOKEN,
    );
    expect(JSON.stringify(intake.normalizedDiff)).not.toContain(
      SYNTHETIC_STRIPE_TEST,
    );
  });
});
