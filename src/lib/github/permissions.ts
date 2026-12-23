export interface PermissionCheckResult {
  valid: boolean;
  missingRequired: string[];
  disallowedWritePermissions: string[];
}

const REQUIRED_PERMISSIONS: Record<string, Array<"read" | "write">> = {
  metadata: ["read", "write"],
  pull_requests: ["read", "write"],
  checks: ["write"],
};

/**
 * Validate that a GitHub App installation grants the required least-privilege
 * permissions and does not hold repository contents write access in the MVP.
 */
export function evaluateLeastPrivilegePermissions(
  permissions: Record<string, string | undefined> | undefined,
): PermissionCheckResult {
  const granted = permissions ?? {};
  const missingRequired: string[] = [];
  const disallowedWritePermissions: string[] = [];

  for (const [scope, allowedLevels] of Object.entries(REQUIRED_PERMISSIONS)) {
    const level = granted[scope];
    if (!level || !allowedLevels.includes(level as "read" | "write")) {
      missingRequired.push(scope);
    }
  }

  if (granted.contents === "write" || granted.contents === "admin") {
    disallowedWritePermissions.push("contents");
  }

  return {
    valid:
      missingRequired.length === 0 && disallowedWritePermissions.length === 0,
    missingRequired,
    disallowedWritePermissions,
  };
}
