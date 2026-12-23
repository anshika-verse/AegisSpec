import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { GET } from "@/app/api/health/route";

describe("GET /api/health", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env = { ...originalEnv };
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  it("returns ok envelope without leaking sensitive config", async () => {
    process.env.SUPABASE_SERVICE_ROLE_KEY = "super-secret-value-never-expose";
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-key";

    const response = await GET();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");

    const text = await response.text();
    expect(text).not.toContain("super-secret-value-never-expose");
    expect(text).not.toContain("https://example.supabase.co");

    const body = JSON.parse(text) as {
      data: {
        status: string;
        service: string;
        timestamp: string;
        dependencies: {
          database: string;
          githubApp: string;
          aiProvider: string;
        };
      };
      requestId: string;
    };

    expect(body.data.status).toBe("ok");
    expect(body.data.service).toBe("aegisspec");
    expect(body.data.dependencies.database).toBe("configured");
    expect(body.data.dependencies.githubApp).toBe("not_configured");
    expect(body.data.dependencies.aiProvider).toBe("not_configured");
    expect(body.requestId).toMatch(/^req_[a-f0-9]+$/);
  });
});
