import { redactSecrets } from "@/lib/analysis/secret-scanner";

export interface RemediationProposal {
  supported: true;
  autoApplySupported: false;
  category: "secret_hygiene";
  label: string;
  filePath: string;
  startLine: number | null;
  endLine: number | null;
  beforeSnippet: string;
  afterSnippet: string;
  unifiedDiffPreview: string;
  limitations: string[];
  testsToRun: string[];
}

export interface UnsupportedRemediationProposal {
  supported: false;
  autoApplySupported: false;
  reason: string;
}

export type RemediationProposalResult =
  | RemediationProposal
  | UnsupportedRemediationProposal;

function toEnvVarName(identifier: string): string {
  const cleaned = identifier
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .replace(/[^A-Za-z0-9_]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .toUpperCase();

  if (!cleaned) return "APP_SECRET";
  if (/^\d/.test(cleaned)) return `APP_${cleaned}`;
  return cleaned;
}

function deriveSafeReplacementLine(
  filePath: string,
  redactedBeforeLine: string,
): string {
  const lowerPath = filePath.toLowerCase();

  // Python assignment: token = "[REDACTED:...]"
  if (lowerPath.endsWith(".py")) {
    const pyMatch = /^(\s*)([A-Za-z_][A-Za-z0-9_]*)\s*=\s*["'].*["']\s*$/.exec(
      redactedBeforeLine,
    );
    const indent = pyMatch?.[1] ?? "";
    const varName = pyMatch?.[2] ?? "secret_value";
    const envName = toEnvVarName(varName);
    return `${indent}${varName} = os.environ.get("${envName}", "")`;
  }

  // Dotenv / shell config: KEY=[REDACTED:...]
  if (lowerPath.endsWith(".env") || lowerPath.endsWith(".sh")) {
    const envMatch = /^(\s*(?:export\s+)?)([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(
      redactedBeforeLine,
    );
    const prefix = envMatch?.[1] ?? "";
    const keyName = envMatch?.[2] ?? "APP_SECRET";
    return `${prefix}${keyName}=`;
  }

  // JS/TS variable declaration: const|let|var name = "[REDACTED:...]";
  const jsVarMatch =
    /^(\s*)(const|let|var)\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*=\s*["'`].*["'`]\s*(;?)\s*$/.exec(
      redactedBeforeLine,
    );
  if (jsVarMatch) {
    const [, indent = "", keyword = "const", varName = "secret", semi = ";"] =
      jsVarMatch;
    const envName = toEnvVarName(varName);
    return `${indent}${keyword} ${varName} = process.env.${envName} ?? ""${semi}`;
  }

  // JS/TS object property: apiKey: "[REDACTED:...]",
  const objPropMatch =
    /^(\s*)([A-Za-z_$][A-Za-z0-9_$]*)\s*:\s*["'`].*["'`]\s*(,?)\s*$/.exec(
      redactedBeforeLine,
    );
  if (objPropMatch) {
    const [, indent = "", propName = "apiKey", comma = ","] = objPropMatch;
    const envName = toEnvVarName(propName);
    return `${indent}${propName}: process.env.${envName} ?? ""${comma}`;
  }

  return `const secretValue = process.env.APP_SECRET ?? "";`;
}

/**
 * Generate a suggestion-only before/after remediation proposal strictly for the
 * narrow `secret_hygiene` category. Never commits, pushes, or auto-applies changes.
 */
export function buildRemediationProposal(params: {
  category: string | null;
  filePath: string | null;
  startLine: number | null;
  endLine: number | null;
  evidenceRedacted: string | null;
}): RemediationProposalResult {
  if (params.category !== "secret_hygiene") {
    return {
      supported: false,
      autoApplySupported: false,
      reason:
        "Before/after code patch proposals are currently scoped only to secret_hygiene findings.",
    };
  }

  const filePath = params.filePath?.trim();
  const rawEvidence = params.evidenceRedacted?.trim();
  if (!filePath || !rawEvidence) {
    return {
      supported: false,
      autoApplySupported: false,
      reason:
        "File path and redacted line evidence are required to construct a before/after proposal.",
    };
  }

  const firstLine = rawEvidence.split(/\r?\n/)[0] ?? rawEvidence;
  const beforeSnippet = redactSecrets(firstLine);
  const afterSnippet = redactSecrets(
    deriveSafeReplacementLine(filePath, beforeSnippet),
  );

  const lineNum = params.startLine ?? 1;
  const unifiedDiffPreview = [
    `--- a/${filePath}`,
    `+++ b/${filePath}`,
    `@@ -${lineNum},1 +${lineNum},1 @@`,
    `- ${beforeSnippet}`,
    `+ ${afterSnippet}`,
  ].join("\n");

  return {
    supported: true,
    autoApplySupported: false,
    category: "secret_hygiene",
    label:
      "Suggestion only — requires human review (cannot be applied automatically)",
    filePath,
    startLine: params.startLine,
    endLine: params.endLine,
    beforeSnippet,
    afterSnippet,
    unifiedDiffPreview,
    limitations: [
      "Verify that the suggested environment variable name matches your runtime configuration and .env.example.",
      "If a real or sensitive credential was ever committed, rotate/revoke it at its provider immediately.",
      "Read-only suggestion: AegisSpec never commits, pushes, or merges changes automatically.",
    ],
    testsToRun: [
      "Run typecheck and unit tests covering the modified configuration module.",
      "Verify behavior when the environment variable is unset or missing.",
      "Confirm no secret value remains in the diff or test fixtures.",
    ],
  };
}
