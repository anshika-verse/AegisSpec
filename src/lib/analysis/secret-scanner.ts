import crypto from "node:crypto";
import type { NormalizedDiffFile } from "@/lib/analysis/diff-normalizer";
import type { Severity } from "@/lib/types/domain";

export interface SecretPatternRule {
  ruleId: string;
  title: string;
  severity: Severity;
  confidence: number;
  pattern: RegExp;
  redactLabel: string;
}

export interface DeterministicSecretFinding {
  fingerprint: string;
  ruleId: string;
  title: string;
  description: string;
  severity: Severity;
  confidence: number;
  category: "secret_hygiene";
  filePath: string;
  startLine: number;
  endLine: number;
  evidenceRedacted: string;
  remediation: string;
}

const SECRET_RULES: SecretPatternRule[] = [
  {
    ruleId: "SEC-GH-TOKEN",
    title: "Potential GitHub token in changed code",
    severity: "critical",
    confidence: 95,
    pattern: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b|\bgithub_pat_[A-Za-z0-9_]{20,}\b/g,
    redactLabel: "GITHUB_TOKEN",
  },
  {
    ruleId: "SEC-AWS-KEY",
    title: "Potential AWS access key ID in changed code",
    severity: "high",
    confidence: 90,
    pattern: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g,
    redactLabel: "AWS_ACCESS_KEY",
  },
  {
    ruleId: "SEC-PRIVATE-KEY",
    title: "Private key block detected in changed code",
    severity: "critical",
    confidence: 98,
    pattern: /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/g,
    redactLabel: "PRIVATE_KEY",
  },
  {
    ruleId: "SEC-STRIPE-OR-SK",
    title: "Potential API secret key in changed code",
    severity: "high",
    confidence: 88,
    pattern: /\bsk_(?:live|test)_[A-Za-z0-9]{16,}\b|\bsk-[A-Za-z0-9_-]{24,}\b/g,
    redactLabel: "API_SECRET_KEY",
  },
  {
    ruleId: "SEC-SLACK-TOKEN",
    title: "Potential Slack token in changed code",
    severity: "high",
    confidence: 90,
    pattern: /\bxox[baprs]-[0-9A-Za-z-]{16,}\b/g,
    redactLabel: "SLACK_TOKEN",
  },
  {
    ruleId: "SEC-GOOGLE-API-KEY",
    title: "Potential Google API key in changed code",
    severity: "high",
    confidence: 88,
    pattern: /\bAIza[0-9A-Za-z\-_]{25,}\b/g,
    redactLabel: "GOOGLE_API_KEY",
  },
  {
    ruleId: "SEC-GENERIC-CREDENTIAL",
    title: "Potential hardcoded credential assignment",
    severity: "medium",
    confidence: 72,
    pattern:
      /(?:api[_-]?key|secret[_-]?key|client[_-]?secret|auth[_-]?token|access[_-]?token|private[_-]?key|password|passwd)\s*[:=]\s*["']([A-Za-z0-9_\-./+=]{12,})["']/gi,
    redactLabel: "CREDENTIAL",
  },
];

const PLACEHOLDER_VALUE_RE =
  /^(?:example|placeholder|changeme|your[_-]|test[_-]?placeholder|redacted|dummy|xxxx+|0000+|\*{4,}|<[^>]+>)$/i;

function isBenignPlaceholder(matched: string, capturedGroup?: string): boolean {
  const value = (capturedGroup ?? matched).trim();
  if (PLACEHOLDER_VALUE_RE.test(value)) {
    return true;
  }
  if (/^(\w)\1{7,}$/.test(value)) {
    return true;
  }
  return false;
}

/**
 * Redact all known secret patterns in any text string before logging,
 * persisting to database, or sending to an AI model.
 */
export function redactSecrets(input: string): string {
  let output = input;

  for (const rule of SECRET_RULES) {
    const regex = new RegExp(rule.pattern.source, rule.pattern.flags);
    output = output.replace(regex, (fullMatch: string, maybeGroupOrOffset: unknown) => {
      const capturedGroup =
        typeof maybeGroupOrOffset === "string" ? maybeGroupOrOffset : undefined;
      if (isBenignPlaceholder(fullMatch, capturedGroup)) {
        return fullMatch;
      }
      if (capturedGroup) {
        return fullMatch.replace(
          capturedGroup,
          `[REDACTED:${rule.redactLabel}]`,
        );
      }
      return `[REDACTED:${rule.redactLabel}]`;
    });
  }

  return output;
}

function buildStableFingerprint(
  ruleId: string,
  filePath: string,
  startLine: number,
  redactedLine: string,
): string {
  return crypto
    .createHash("sha256")
    .update(`${ruleId}::${filePath}::${startLine}::${redactedLine.trim()}`)
    .digest("hex")
    .slice(0, 32);
}

/**
 * Scan normalized changed lines deterministically for synthetic/hardcoded secrets.
 * Operates strictly on static text without executing any PR code.
 */
export function scanDiffForSecrets(
  files: NormalizedDiffFile[],
): DeterministicSecretFinding[] {
  const findings: DeterministicSecretFinding[] = [];
  const seenFingerprints = new Set<string>();

  for (const file of files) {
    for (const line of file.addedLines) {
      for (const rule of SECRET_RULES) {
        const regex = new RegExp(rule.pattern.source, rule.pattern.flags);
        let match: RegExpExecArray | null;
        let matchedNonBenign = false;

        while ((match = regex.exec(line.content)) !== null) {
          if (!isBenignPlaceholder(match[0], match[1])) {
            matchedNonBenign = true;
            break;
          }
        }

        if (!matchedNonBenign) {
          continue;
        }

        const redactedLine = redactSecrets(line.content).trim().slice(0, 240);
        const fingerprint = buildStableFingerprint(
          rule.ruleId,
          file.filename,
          line.lineNumber,
          redactedLine,
        );

        if (seenFingerprints.has(fingerprint)) {
          continue;
        }
        seenFingerprints.add(fingerprint);

        findings.push({
          fingerprint,
          ruleId: rule.ruleId,
          title: rule.title,
          description:
            "Deterministic pattern matching detected a potential credential or secret literal in added code lines.",
          severity: rule.severity,
          confidence: rule.confidence,
          category: "secret_hygiene",
          filePath: file.filename,
          startLine: line.lineNumber,
          endLine: line.lineNumber,
          evidenceRedacted: redactedLine,
          remediation:
            "Remove hardcoded credentials from source control, rotate the exposed test/credential value, and inject secrets via environment variables or a managed secret store.",
        });
      }
    }
  }

  return findings;
}

/**
 * Return a copy of normalized files with all patches and added lines redacted
 * so no raw secret value is passed to AI models or stored.
 */
export function redactNormalizedFiles(
  files: NormalizedDiffFile[],
): NormalizedDiffFile[] {
  return files.map((file) => ({
    ...file,
    addedLines: file.addedLines.map((line) => ({
      lineNumber: line.lineNumber,
      content: redactSecrets(line.content),
    })),
    normalizedPatch: redactSecrets(file.normalizedPatch),
  }));
}
