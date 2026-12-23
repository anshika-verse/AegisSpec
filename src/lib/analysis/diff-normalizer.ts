export interface RawPullRequestFile {
  filename: string;
  status: string;
  additions: number;
  deletions: number;
  patch?: string | null;
}

export interface LineRange {
  start: number;
  end: number;
}

export interface AddedDiffLine {
  lineNumber: number;
  content: string;
}

export interface NormalizedDiffFile {
  filename: string;
  status: string;
  language: string;
  patchTruncated: boolean;
  changedLineRanges: LineRange[];
  addedLines: AddedDiffLine[];
  normalizedPatch: string;
}

export interface ExcludedDiffFile {
  filename: string;
  reason:
    | "removed"
    | "binary_or_missing_patch"
    | "excluded_extension"
    | "vendor_or_generated"
    | "file_limit_exceeded"
    | "total_size_limit_exceeded";
}

export interface DiffNormalizationLimits {
  maxFiles: number;
  maxPatchCharsPerFile: number;
  maxTotalPatchChars: number;
}

export const DEFAULT_DIFF_LIMITS: DiffNormalizationLimits = {
  maxFiles: 40,
  maxPatchCharsPerFile: 25_000,
  maxTotalPatchChars: 120_000,
};

export interface NormalizedPullRequestDiff {
  files: NormalizedDiffFile[];
  excludedFiles: ExcludedDiffFile[];
  totalAddedLines: number;
  truncated: boolean;
}

const BINARY_EXTENSIONS = new Set([
  ".png",
  ".jpg",
  ".jpeg",
  ".gif",
  ".webp",
  ".ico",
  ".svg",
  ".pdf",
  ".zip",
  ".tar",
  ".gz",
  ".7z",
  ".woff",
  ".woff2",
  ".ttf",
  ".eot",
  ".exe",
  ".dll",
  ".so",
  ".dylib",
  ".bin",
  ".class",
  ".jar",
  ".pyc",
  ".sqlite",
  ".db",
]);

const VENDOR_OR_GENERATED_SEGMENTS = [
  "node_modules/",
  "vendor/",
  "dist/",
  "build/",
  ".next/",
  "out/",
  "coverage/",
  "target/",
  "__pycache__/",
  ".git/",
];

const LOCKFILE_BASENAMES = new Set([
  "package-lock.json",
  "yarn.lock",
  "pnpm-lock.yaml",
  "bun.lockb",
  "cargo.lock",
  "poetry.lock",
  "gemfile.lock",
  "composer.lock",
]);

const HUNK_HEADER_RE = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/;

function getFileExtension(filename: string): string {
  const base = filename.split("/").pop() ?? filename;
  const idx = base.lastIndexOf(".");
  return idx >= 0 ? base.slice(idx).toLowerCase() : "";
}

function inferLanguage(filename: string): string {
  const ext = getFileExtension(filename);
  const map: Record<string, string> = {
    ".ts": "typescript",
    ".tsx": "typescript",
    ".js": "javascript",
    ".jsx": "javascript",
    ".mjs": "javascript",
    ".cjs": "javascript",
    ".py": "python",
    ".go": "go",
    ".rs": "rust",
    ".java": "java",
    ".rb": "ruby",
    ".php": "php",
    ".cs": "csharp",
    ".sql": "sql",
    ".yml": "yaml",
    ".yaml": "yaml",
    ".json": "json",
    ".env": "dotenv",
    ".sh": "shell",
    ".md": "markdown",
  };
  return map[ext] ?? "text";
}

export function classifyFileExclusion(
  file: RawPullRequestFile,
): ExcludedDiffFile["reason"] | null {
  if (file.status === "removed") {
    return "removed";
  }

  const normalizedPath = file.filename.replace(/\\/g, "/").toLowerCase();
  if (
    VENDOR_OR_GENERATED_SEGMENTS.some(
      (seg) =>
        normalizedPath.startsWith(seg) || normalizedPath.includes(`/${seg}`),
    )
  ) {
    return "vendor_or_generated";
  }

  const basename = normalizedPath.split("/").pop() ?? normalizedPath;
  if (
    LOCKFILE_BASENAMES.has(basename) ||
    basename.endsWith(".min.js") ||
    basename.endsWith(".min.css") ||
    basename.endsWith(".map")
  ) {
    return "vendor_or_generated";
  }

  const ext = getFileExtension(normalizedPath);
  if (BINARY_EXTENSIONS.has(ext)) {
    return "binary_or_missing_patch";
  }

  if (typeof file.patch !== "string" || file.patch.trim().length === 0) {
    return "binary_or_missing_patch";
  }

  return null;
}

/**
 * Parse a unified diff patch safely and map added lines to exact new-file line numbers.
 * Never throws on malformed patches.
 */
export function parseUnifiedPatchLines(patch: string): {
  changedLineRanges: LineRange[];
  addedLines: AddedDiffLine[];
} {
  const lines = patch.split(/\r?\n/);
  const addedLines: AddedDiffLine[] = [];
  const changedLineRanges: LineRange[] = [];

  let currentNewLine = 0;
  let inHunk = false;
  let rangeStart: number | null = null;
  let rangeEnd: number | null = null;

  const flushRange = () => {
    if (rangeStart !== null && rangeEnd !== null) {
      changedLineRanges.push({ start: rangeStart, end: rangeEnd });
      rangeStart = null;
      rangeEnd = null;
    }
  };

  for (const rawLine of lines) {
    if (rawLine.startsWith("@@")) {
      flushRange();
      const match = HUNK_HEADER_RE.exec(rawLine);
      if (match && match[1]) {
        const parsedStart = Number.parseInt(match[1], 10);
        if (Number.isFinite(parsedStart) && parsedStart >= 0) {
          currentNewLine = parsedStart;
          inHunk = true;
          continue;
        }
      }
      inHunk = false;
      continue;
    }

    if (!inHunk) {
      continue;
    }

    if (rawLine.startsWith("+++") || rawLine.startsWith("---")) {
      continue;
    }

    if (rawLine.startsWith("\\ No newline")) {
      continue;
    }

    if (rawLine.startsWith("+")) {
      const lineNum = Math.max(1, currentNewLine);
      addedLines.push({
        lineNumber: lineNum,
        content: rawLine.slice(1),
      });
      if (rangeStart === null) {
        rangeStart = lineNum;
        rangeEnd = lineNum;
      } else if (rangeEnd !== null && lineNum === rangeEnd + 1) {
        rangeEnd = lineNum;
      } else {
        flushRange();
        rangeStart = lineNum;
        rangeEnd = lineNum;
      }
      currentNewLine += 1;
      continue;
    }

    if (rawLine.startsWith("-")) {
      flushRange();
      continue;
    }

    // Context line (prefixed with space or unprefixed)
    flushRange();
    currentNewLine += 1;
  }

  flushRange();
  return { changedLineRanges, addedLines };
}

/**
 * Check whether a proposed line range overlaps any normalized changed lines in the file.
 */
export function isLineRangeInChangedDiff(
  changedRanges: LineRange[],
  startLine: number,
  endLine: number,
): boolean {
  if (startLine <= 0 || endLine < startLine) return false;
  return changedRanges.some(
    (range) => startLine <= range.end && endLine >= range.start,
  );
}

/**
 * Normalize changed PR files, enforce exclusions and size limits, and extract line mappings.
 */
export function normalizePullRequestDiff(
  rawFiles: RawPullRequestFile[],
  limits: DiffNormalizationLimits = DEFAULT_DIFF_LIMITS,
): NormalizedPullRequestDiff {
  const files: NormalizedDiffFile[] = [];
  const excludedFiles: ExcludedDiffFile[] = [];
  let totalChars = 0;
  let totalAddedLines = 0;
  let truncated = false;

  for (const rawFile of rawFiles) {
    const normalizedFilename = rawFile.filename.replace(/\\/g, "/");
    const exclusionReason = classifyFileExclusion(rawFile);
    if (exclusionReason) {
      excludedFiles.push({
        filename: normalizedFilename,
        reason: exclusionReason,
      });
      continue;
    }

    if (files.length >= limits.maxFiles) {
      truncated = true;
      excludedFiles.push({
        filename: normalizedFilename,
        reason: "file_limit_exceeded",
      });
      continue;
    }

    const originalPatch = rawFile.patch ?? "";
    let patchSlice = originalPatch;
    let patchTruncated = false;

    if (patchSlice.length > limits.maxPatchCharsPerFile) {
      patchSlice = patchSlice.slice(0, limits.maxPatchCharsPerFile);
      patchTruncated = true;
      truncated = true;
    }

    if (totalChars + patchSlice.length > limits.maxTotalPatchChars) {
      const remaining = limits.maxTotalPatchChars - totalChars;
      if (remaining < 200) {
        truncated = true;
        excludedFiles.push({
          filename: normalizedFilename,
          reason: "total_size_limit_exceeded",
        });
        continue;
      }
      patchSlice = patchSlice.slice(0, remaining);
      patchTruncated = true;
      truncated = true;
    }

    totalChars += patchSlice.length;
    const { changedLineRanges, addedLines } = parseUnifiedPatchLines(patchSlice);
    totalAddedLines += addedLines.length;

    files.push({
      filename: normalizedFilename,
      status: rawFile.status,
      language: inferLanguage(normalizedFilename),
      patchTruncated,
      changedLineRanges,
      addedLines,
      normalizedPatch: patchSlice,
    });
  }

  return {
    files,
    excludedFiles,
    totalAddedLines,
    truncated,
  };
}
