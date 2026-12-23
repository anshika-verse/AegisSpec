import "server-only";

import crypto from "node:crypto";
import type { AppSupabaseClient } from "@/lib/db/queries";
import {
  DEMO_POLICY_CONTROLS,
  DEMO_POLICY_PACK,
  deterministicUuid,
} from "@/lib/policy/demo-pack";
import { chunkPolicyControl } from "@/lib/policy/chunker";
import {
  EXPECTED_EMBEDDING_DIMENSION,
  formatPgVector,
  generateEmbedding,
  getEmbeddingConfig,
} from "@/lib/ai/embeddings";

export interface SeedPolicyPackResult {
  packId: string;
  sourcesSeeded: number;
  chunksSeeded: number;
  embeddingsGenerated: number;
}

export type EmbeddingGeneratorFn = (
  text: string,
) => Promise<{ embedding: number[]; model: string }>;

/**
 * Idempotently seed the approved demo policy pack, sources, and chunks,
 * generating pgvector embeddings when an embedding provider is configured.
 */
export async function seedDemoPolicyPack(
  admin: AppSupabaseClient,
  embedFn?: EmbeddingGeneratorFn,
): Promise<SeedPolicyPackResult> {
  const packId = deterministicUuid(
    `pack::${DEMO_POLICY_PACK.name}::${DEMO_POLICY_PACK.version}`,
  );

  const { error: packErr } = await admin.from("policy_packs").upsert(
    {
      id: packId,
      name: DEMO_POLICY_PACK.name,
      version: DEMO_POLICY_PACK.version,
      description: DEMO_POLICY_PACK.description,
      status: DEMO_POLICY_PACK.status,
    },
    { onConflict: "name,version" },
  );

  if (packErr) {
    throw new Error("Failed to seed policy pack.");
  }

  const embeddingAvailable = Boolean(embedFn || getEmbeddingConfig());
  let sourcesSeeded = 0;
  let chunksSeeded = 0;
  let embeddingsGenerated = 0;

  for (const control of DEMO_POLICY_CONTROLS) {
    const sourceId = deterministicUuid(
      `source::${DEMO_POLICY_PACK.version}::${control.controlId}`,
    );
    const contentHash = crypto
      .createHash("sha256")
      .update(`${control.sourceTitle}::${control.versionLabel}::${control.content}`)
      .digest("hex");

    const { error: sourceErr } = await admin.from("policy_sources").upsert(
      {
        id: sourceId,
        policy_pack_id: packId,
        source_type: control.sourceType,
        title: control.sourceTitle,
        publisher: control.publisher,
        source_url: control.sourceUrl,
        version_label: control.versionLabel,
        license_or_usage_note:
          "Original engineering control with verified public reference URL.",
        verified_by: "AegisSpec Maintainers",
        verified_at: new Date().toISOString(),
        content_hash: contentHash,
      },
      { onConflict: "id" },
    );

    if (sourceErr) {
      throw new Error(`Failed to seed policy source for ${control.controlId}.`);
    }
    sourcesSeeded += 1;

    const chunks = chunkPolicyControl(control, sourceId);
    for (const chunk of chunks) {
      let embeddingStr: string | null = null;
      let embeddingModel: string | null = null;

      if (embeddingAvailable) {
        const result = embedFn
          ? await embedFn(`${chunk.title}\n${chunk.content}`)
          : await generateEmbedding(`${chunk.title}\n${chunk.content}`);
        embeddingStr = formatPgVector(result.embedding);
        embeddingModel = result.model;
        embeddingsGenerated += 1;
      }

      const { error: chunkErr } = await admin.from("policy_chunks").upsert(
        {
          id: chunk.id,
          source_id: chunk.sourceId,
          control_id: chunk.controlId,
          section_ref: chunk.sectionRef,
          title: chunk.title,
          content: chunk.content,
          category: chunk.category,
          embedding: embeddingStr,
          metadata: {
            ...chunk.metadata,
            content_hash: chunk.contentHash,
            embedding_dimension: EXPECTED_EMBEDDING_DIMENSION,
            ...(embeddingModel ? { embedding_model: embeddingModel } : {}),
          },
          is_approved: true,
        },
        { onConflict: "id" },
      );

      if (chunkErr) {
        throw new Error(`Failed to seed policy chunk ${chunk.controlId}.`);
      }
      chunksSeeded += 1;
    }
  }

  return {
    packId,
    sourcesSeeded,
    chunksSeeded,
    embeddingsGenerated,
  };
}
