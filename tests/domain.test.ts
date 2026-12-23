import { describe, it, expect } from "vitest";
import { getConfidenceBand } from "@/lib/types/domain";
import { apiError, apiSuccess } from "@/lib/api/response";

describe("getConfidenceBand", () => {
  it("maps scores into conservative UI bands", () => {
    expect(getConfidenceBand(95)).toEqual({
      band: "high",
      label: "High confidence",
    });
    expect(getConfidenceBand(85)).toEqual({
      band: "high",
      label: "High confidence",
    });
    expect(getConfidenceBand(70)).toEqual({
      band: "medium",
      label: "Medium confidence",
    });
    expect(getConfidenceBand(60)).toEqual({
      band: "medium",
      label: "Medium confidence",
    });
    expect(getConfidenceBand(59)).toEqual({
      band: "low",
      label: "Low confidence — human review",
    });
    expect(getConfidenceBand(-10)).toEqual({
      band: "low",
      label: "Low confidence — human review",
    });
  });
});

describe("API response helpers", () => {
  it("formats success and error envelopes consistently", async () => {
    const okRes = apiSuccess({ hello: "world" }, 201, "req_test1");
    expect(okRes.status).toBe(201);
    expect(await okRes.json()).toEqual({
      data: { hello: "world" },
      requestId: "req_test1",
    });

    const errRes = apiError(
      "VALIDATION_ERROR",
      "Invalid input",
      400,
      [{ field: "status" }],
      "req_test2",
    );
    expect(errRes.status).toBe(400);
    expect(await errRes.json()).toEqual({
      error: {
        code: "VALIDATION_ERROR",
        message: "Invalid input",
        details: [{ field: "status" }],
      },
      requestId: "req_test2",
    });
  });
});
