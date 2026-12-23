import "server-only";
import { fetchWithRetry } from "@/lib/http/retry";

export const EXPECTED_EMBEDDING_DIMENSION = 1536;

export type SupportedAIProvider = "openai" | "gemini";

export interface EmbeddingConfig {
  provider: SupportedAIProvider;
  apiKey: string;
  model: string;
}

export class EmbeddingDimensionError extends Error {
  constructor(actual: number, expected = EXPECTED_EMBEDDING_DIMENSION) {
    super(
      `Embedding dimension mismatch: expected ${expected}, received ${actual}.`,
    );
    this.name = "EmbeddingDimensionError";
  }
}

export class EmbeddingUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EmbeddingUnavailableError";
  }
}

export function getEmbeddingConfig(): EmbeddingConfig | null {
  const rawProvider = process.env.AI_PROVIDER?.trim().toLowerCase();
  const apiKey = process.env.AI_API_KEY?.trim();
  const model = process.env.EMBEDDING_MODEL?.trim();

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

export function validateEmbeddingVector(
  vector: unknown,
  expectedDim = EXPECTED_EMBEDDING_DIMENSION,
): number[] {
  if (!Array.isArray(vector)) {
    throw new EmbeddingDimensionError(0, expectedDim);
  }
  if (vector.length !== expectedDim) {
    throw new EmbeddingDimensionError(vector.length, expectedDim);
  }
  const validated: number[] = [];
  for (const val of vector) {
    if (typeof val !== "number" || !Number.isFinite(val)) {
      throw new EmbeddingUnavailableError("Embedding contains invalid numeric value.");
    }
    validated.push(val);
  }
  return validated;
}

export function formatPgVector(vector: number[]): string {
  const valid = validateEmbeddingVector(vector);
  return `[${valid.join(",")}]`;
}

export async function generateEmbedding(
  inputText: string,
  configOverride?: EmbeddingConfig | null,
): Promise<{ embedding: number[]; model: string; provider: SupportedAIProvider }> {
  const config = configOverride ?? getEmbeddingConfig();
  if (!config) {
    throw new EmbeddingUnavailableError(
      "Embedding provider is not configured.",
    );
  }

  const trimmed = inputText.trim();
  if (!trimmed) {
    throw new EmbeddingUnavailableError("Cannot embed empty text.");
  }

  if (config.provider === "openai") {
    const response = await fetchWithRetry(
      "https://api.openai.com/v1/embeddings",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${config.apiKey}`,
        },
        body: JSON.stringify({
          model: config.model,
          input: trimmed,
          dimensions: EXPECTED_EMBEDDING_DIMENSION,
        }),
      },
      { timeoutMs: 15_000, maxRetries: 1 },
    );

    if (!response.ok) {
      throw new EmbeddingUnavailableError(
        `Embedding request failed with status ${response.status}.`,
      );
    }

    const payload = (await response.json()) as {
      data?: Array<{ embedding?: unknown }>;
    };
    const embedding = validateEmbeddingVector(payload.data?.[0]?.embedding);
    return { embedding, model: config.model, provider: config.provider };
  }

  // Gemini embedding API
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(config.model)}:embedContent?key=${encodeURIComponent(config.apiKey)}`;
  const response = await fetchWithRetry(
    endpoint,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        content: {
          parts: [{ text: trimmed }],
        },
        outputDimensionality: EXPECTED_EMBEDDING_DIMENSION,
      }),
    },
    { timeoutMs: 15_000, maxRetries: 1 },
  );

  if (!response.ok) {
    throw new EmbeddingUnavailableError(
      `Embedding request failed with status ${response.status}.`,
    );
  }

  const payload = (await response.json()) as {
    embedding?: { values?: unknown };
  };
  const embedding = validateEmbeddingVector(payload.embedding?.values);
  return { embedding, model: config.model, provider: config.provider };
}
