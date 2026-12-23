import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { buildRemediationProposal } from "@/lib/analysis/remediation-proposal";
import { SYNTHETIC_GH_TOKEN } from "./fixtures/pr-diffs";

describe("Suggestion-only remediation proposal", () => {
  it("builds before/after env-var proposal for JS/TS secret_hygiene finding with limitations and tests", () => {
    const proposal = buildRemediationProposal({
      category: "secret_hygiene",
      filePath: "src/config/github.ts",
      startLine: 11,
      endLine: 11,
      evidenceRedacted: `  const githubToken = "${SYNTHETIC_GH_TOKEN}";`,
    });

    expect(proposal.supported).toBe(true);
    expect(proposal.autoApplySupported).toBe(false);
    if (proposal.supported) {
      expect(proposal.label).toContain("Suggestion only");
      expect(proposal.label).toContain("cannot be applied automatically");
      expect(proposal.beforeSnippet).not.toContain(SYNTHETIC_GH_TOKEN);
      expect(proposal.beforeSnippet).toContain("[REDACTED:GITHUB_TOKEN]");
      expect(proposal.afterSnippet).toBe(
        'const githubToken = process.env.GITHUB_TOKEN ?? "";',
      );
      expect(proposal.unifiedDiffPreview).toContain("--- a/src/config/github.ts");
      expect(proposal.limitations.length).toBeGreaterThanOrEqual(2);
      expect(proposal.testsToRun.length).toBeGreaterThanOrEqual(2);
    }
  });

  it("supports Python assignment remediation cleanly", () => {
    const proposal = buildRemediationProposal({
      category: "secret_hygiene",
      filePath: "app/settings.py",
      startLine: 4,
      endLine: 4,
      evidenceRedacted: 'api_secret = "[REDACTED:CREDENTIAL]"',
    });

    expect(proposal.supported).toBe(true);
    if (proposal.supported) {
      expect(proposal.afterSnippet).toBe(
        'api_secret = os.environ.get("API_SECRET", "")',
      );
    }
  });

  it("returns unsupported for categories outside the safe scope", () => {
    const proposal = buildRemediationProposal({
      category: "access_control",
      filePath: "src/app/api/admin/route.ts",
      startLine: 12,
      endLine: 15,
      evidenceRedacted: "export async function POST() {",
    });

    expect(proposal.supported).toBe(false);
    expect(proposal.autoApplySupported).toBe(false);
  });

  it("never calls GitHub repository commit, file-write, or PR merge APIs anywhere in src/", () => {
    const srcDir = path.resolve(process.cwd(), "src");
    const forbiddenCalls = [
      "createOrUpdateFileContents",
      "pulls.merge",
      "git.createCommit",
      "git.updateRef",
    ];

    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          walk(full);
        } else if (entry.name.endsWith(".ts") || entry.name.endsWith(".tsx")) {
          const content = fs.readFileSync(full, "utf8");
          for (const call of forbiddenCalls) {
            expect(content).not.toContain(call);
          }
        }
      }
    };
    walk(srcDir);
  });
});
