import "server-only";

import type { z } from "zod";
import type { SupportedAIProvider } from "@/lib/ai/embeddings";
import { fetchWithRetry } from "@/lib/http/retry";

export interface AIChatConfig {
  provider: SupportedAIProvider;
  apiKey: string;
  model: string;
}

export class AIProviderUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AIProviderUnavailableError";
  }
}

export class AISchemaValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AISchemaValidationError";
  }
}

export function getAIChatConfig(): AIChatConfig | null {
  const rawProvider = process.env.AI_PROVIDER?.trim().toLowerCase();
  const apiKey = process.env.AI_API_KEY?.trim();
  const model = process.env.AI_MODEL?.trim();

  if (!rawProvider || !apiKey || !model) {
    return null;
  }

  if (rawProvider !== "openai" && rawProvider !== "gemini") {
    return null;
  }

  return {
    provider: rawProvider,
    apiKey,
    model,
  };
}

export type StructuredModelCaller = (params: {
  systemPrompt: string;
  userPrompt: string;
}) => Promise<string>;

async function callProviderRaw(
  config: AIChatConfig,
  systemPrompt: string,
  userPrompt: string,
): Promise<string> {
  if (config.provider === "openai") {
    const response = await fetchWithRetry(
      "https://api.openai.com/v1/chat/completions",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${config.apiKey}`,
        },
        body: JSON.stringify({
          model: config.model,
          temperature: 0.1,
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: userPrompt },
          ],
        }),
      },
      { timeoutMs: 25_000, maxRetries: 1 },
    );

    if (!response.ok) {
      throw new AIProviderUnavailableError(
        `AI provider returned status ${response.status}.`,
      );
    }

    const json = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = json.choices?.[0]?.message?.content;
    if (!content) {
      throw new AIProviderUnavailableError("AI provider returned empty text.");
    }
    return content;
  }

  // Gemini generateContent with JSON mime type
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(config.model)}:generateContent?key=${encodeURIComponent(config.apiKey)}`;
  const response = await fetchWithRetry(
    endpoint,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        systemInstruction: {
          parts: [{ text: systemPrompt }],
        },
        contents: [
          {
            role: "user",
            parts: [{ text: userPrompt }],
          },
        ],
        generationConfig: {
          temperature: 0.1,
          responseMimeType: "application/json",
        },
      }),
    },
    { timeoutMs: 25_000, maxRetries: 1 },
  );

  if (!response.ok) {
    throw new AIProviderUnavailableError(
      `AI provider returned status ${response.status}.`,
    );
  }

  const json = (await response.json()) as {
    candidates?: Array<{
      content?: { parts?: Array<{ text?: string }> };
    }>;
  };
  const content = json.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!content) {
    throw new AIProviderUnavailableError("AI provider returned empty text.");
  }
  return content;
}

function stripMarkdownCodeFences(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith("```")) {
    return trimmed
      .replace(/^```(?:json)?\s*/i, "")
      .replace(/\s*```$/, "")
      .trim();
  }
  return trimmed;
}

/**
 * Execute a structured JSON completion and validate against a Zod schema,
 * performing at most one bounded JSON-repair pass on malformed output.
 */
export async function generateValidatedJson<T>(params: {
  systemPrompt: string;
  userPrompt: string;
  schema: z.ZodType<T>;
  schemaHint: string;
  caller?: StructuredModelCaller;
  configOverride?: AIChatConfig | null;
}): Promise<{ data: T; repaired: boolean }> {
  const callModel: StructuredModelCaller =
    params.caller ??
    (async ({ systemPrompt, userPrompt }) => {
      const config = params.configOverride ?? getAIChatConfig();
      if (!config) {
        throw new AIProviderUnavailableError("AI model provider is not configured.");
      }
      return callProviderRaw(config, systemPrompt, userPrompt);
    });

  const firstRaw = await callModel({
    systemPrompt: params.systemPrompt,
    userPrompt: params.userPrompt,
  });

  const tryParseAndValidate = (raw: string): { ok: true; data: T } | { ok: false; error: string } => {
    try {
      const parsedJson = JSON.parse(stripMarkdownCodeFences(raw));
      const validated = params.schema.safeParse(parsedJson);
      if (validated.success) {
        return { ok: true, data: validated.data };
      }
      return {
        ok: false,
        error: validated.error.issues
          .slice(0, 5)
          .map((i) => `${i.path.join(".")}: ${i.message}`)
          .join("; "),
      };
    } catch {
      return { ok: false, error: "Response is not valid JSON." };
    }
  };

  const firstAttempt = tryParseAndValidate(firstRaw);
  if (firstAttempt.ok) {
    return { data: firstAttempt.data, repaired: false };
  }

  // Bounded single repair pass for malformed JSON/schema.
  const repairPrompt = [
    "Your previous JSON output failed schema validation.",
    `Validation errors: ${firstAttempt.error}`,
    `Expected JSON shape: ${params.schemaHint}`,
    "Return ONLY valid JSON matching the schema. Do not include markdown fences or commentary.",
    `Invalid output snippet: ${firstRaw.slice(0, 1500)}`,
  ].join("\n\n");

  const secondRaw = await callModel({
    systemPrompt:
      "You repair malformed JSON to match a strict schema. Output valid JSON only.",
    userPrompt: repairPrompt,
  });

  const secondAttempt = tryParseAndValidate(secondRaw);
  if (secondAttempt.ok) {
    return { data: secondAttempt.data, repaired: true };
  }

  throw new AISchemaValidationError(
    `Model output remained schema-invalid after repair: ${secondAttempt.error}`,
  );
}
