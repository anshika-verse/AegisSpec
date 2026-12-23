import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import { evaluateLeastPrivilegePermissions } from "@/lib/github/permissions";
import {
  createSignedInstallState,
  verifySignedInstallState,
} from "@/lib/github/install-state";

vi.mock("@/lib/supabase/server", () => ({
  requireAuthenticatedUser: vi.fn(),
  getAuthenticatedUser: vi.fn(),
  createSupabaseServerClient: vi.fn(),
}));

vi.mock("@/lib/supabase/admin", () => ({
  createSupabaseAdminClient: vi.fn(),
}));

import { requireAuthenticatedUser } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { GET as installRoute, INSTALL_NONCE_COOKIE } from "@/app/api/github/install/route";
import { GET as callbackRoute } from "@/app/api/github/callback/route";
import { GET as listReposRoute } from "@/app/api/repositories/route";
import { DELETE as deleteRepoRoute } from "@/app/api/repositories/[repositoryId]/route";

describe("evaluateLeastPrivilegePermissions", () => {
  it("accepts minimal required permissions without contents write", () => {
    const res = evaluateLeastPrivilegePermissions({
      metadata: "read",
      pull_requests: "read",
      checks: "write",
    });
    expect(res.valid).toBe(true);
    expect(res.missingRequired).toEqual([]);
    expect(res.disallowedWritePermissions).toEqual([]);
  });

  it("rejects missing checks write or disallowed contents write", () => {
    const missingChecks = evaluateLeastPrivilegePermissions({
      metadata: "read",
      pull_requests: "read",
      checks: "read",
    });
    expect(missingChecks.valid).toBe(false);
    expect(missingChecks.missingRequired).toContain("checks");

    const hasContentsWrite = evaluateLeastPrivilegePermissions({
      metadata: "read",
      pull_requests: "read",
      checks: "write",
      contents: "write",
    });
    expect(hasContentsWrite.valid).toBe(false);
    expect(hasContentsWrite.disallowedWritePermissions).toContain("contents");
  });
});

describe("GitHub install state signing", () => {
  const originalSecret = process.env.AUTH_SECRET;

  beforeEach(() => {
    process.env.AUTH_SECRET = "test-secret-with-at-least-32-chars";
  });

  afterEach(() => {
    process.env.AUTH_SECRET = originalSecret;
    vi.useRealTimers();
  });

  it("verifies valid signed state bound to userId and nonce", () => {
    const { token, nonce } = createSignedInstallState("user-1", "/settings");
    const verified = verifySignedInstallState(token, "user-1", nonce);
    expect(verified).not.toBeNull();
    expect(verified?.userId).toBe("user-1");
    expect(verified?.returnTo).toBe("/settings");
  });

  it("rejects tampered state, wrong user, wrong nonce, and expired state", () => {
    const { token, nonce } = createSignedInstallState("user-1", "/settings");

    expect(verifySignedInstallState(token, "user-2", nonce)).toBeNull();
    expect(verifySignedInstallState(token, "user-1", "wrong-nonce")).toBeNull();
    expect(verifySignedInstallState(`${token}x`, "user-1", nonce)).toBeNull();

    vi.useFakeTimers();
    vi.setSystemTime(Date.now() + 11 * 60 * 1000);
    expect(verifySignedInstallState(token, "user-1", nonce)).toBeNull();
  });
});

describe("GitHub App routes security", () => {
  const originalSecret = process.env.AUTH_SECRET;

  beforeEach(() => {
    vi.resetAllMocks();
    process.env.AUTH_SECRET = "test-secret-with-at-least-32-chars";
  });

  afterEach(() => {
    process.env.AUTH_SECRET = originalSecret;
  });

  it("rejects unauthenticated requests across install and repository routes", async () => {
    vi.mocked(requireAuthenticatedUser).mockResolvedValue(null);

    const installRes = await installRoute(
      new NextRequest("http://localhost:3000/api/github/install"),
    );
    expect(installRes.status).toBe(401);

    const reposRes = await listReposRoute();
    expect(reposRes.status).toBe(401);

    const delRes = await deleteRepoRoute(
      new NextRequest(
        "http://localhost:3000/api/repositories/11111111-1111-4111-8111-111111111111",
        { method: "DELETE" },
      ),
      {
        params: Promise.resolve({
          repositoryId: "11111111-1111-4111-8111-111111111111",
        }),
      },
    );
    expect(delRes.status).toBe(401);
  });

  it("blocks claiming an installation already owned by another user", async () => {
    const userA = "11111111-1111-4111-8111-111111111111";
    const userB = "22222222-2222-4222-8222-222222222222";

    vi.mocked(requireAuthenticatedUser).mockResolvedValue({
      user: { id: userA } as never,
      supabase: {} as never,
    });

    vi.mocked(createSupabaseAdminClient).mockReturnValue({
      from: () => ({
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({
              data: { owner_user_id: userB, status: "active" },
              error: null,
            }),
          }),
        }),
      }),
    } as never);

    const { token, nonce } = createSignedInstallState(userA, "/settings");
    const req = new NextRequest(
      `http://localhost:3000/api/github/callback?installation_id=999&setup_action=install&state=${encodeURIComponent(token)}`,
      {
        headers: {
          cookie: `${INSTALL_NONCE_COOKIE}=${nonce}`,
        },
      },
    );

    const res = await callbackRoute(req);
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toContain(
      "/settings?error=installation_already_claimed",
    );
  });

  it("never stores installation tokens in github_installations schema", () => {
    const schemaSql = fs.readFileSync(
      path.resolve(process.cwd(), "supabase/migrations/0001_initial_schema.sql"),
      "utf8",
    );
    const match = schemaSql.match(
      /CREATE TABLE IF NOT EXISTS public\.github_installations \(([\s\S]*?)\);/,
    );
    expect(match).not.toBeNull();
    expect(match?.[1]?.toLowerCase()).not.toContain("token");
  });
});
