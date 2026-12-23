import type { AppSupabaseClient } from "@/lib/db/queries";
import type { PolicyCategory } from "@/lib/policy/demo-pack";
import {
  EmbeddingDimensionError,
  EmbeddingUnavailableError,
  formatPgVector,
  generateEmbedding,
} from "@/lib/ai/embeddings";
import type { EmbeddingGeneratorFn } from "@/lib/policy/seeder";

export interface RetrievedPolicyChunk {
  chunkId: string;
  sourceId: string;
  controlId: string;
  sectionRef: string;
  title: string;
  content: string;
  category: string;
  sourceTitle: string;
  sourceType: "official" | "internal" | "engineering_guidance";
  publisher: string | null;
  sourceUrl: string | null;
  versionLabel: string | null;
  similarity: number;
}

export interface PolicyRetrievalResult {
  status: "ok" | "empty" | "unavailable";
  chunks: RetrievedPolicyChunk[];
  reason?: string;
}

export async function retrieveRelevantPolicyChunks(
  supabase: AppSupabaseClient,
  params: {
    queryText: string;
    categories?: PolicyCategory[];
    threshold?: number;
    limit?: number;
  },
  embedFn?: EmbeddingGeneratorFn,
): Promise<PolicyRetrievalResult> {
  const trimmed = params.queryText.trim();
  if (!trimmed) {
    return { status: "empty", chunks: [] };
  }

  let embeddingVector: string;
  let embeddingModel: string;
  try {
    const res = embedFn
      ? await embedFn(trimmed)
      : await generateEmbedding(trimmed);
    embeddingVector = formatPgVector(res.embedding);
    embeddingModel = res.model;
  } catch (err) {
    if (err instanceof EmbeddingDimensionError) {
      return {
        status: "unavailable",
        chunks: [],
        reason: "embedding_dimension_mismatch",
      };
    }
    if (err instanceof EmbeddingUnavailableError) {
      return {
        status: "unavailable",
        chunks: [],
        reason: "embedding_provider_unavailable",
      };
    }
    return {
      status: "unavailable",
      chunks: [],
      reason: "embedding_error",
    };
  }

  const threshold = Math.max(0, Math.min(1, params.threshold ?? 0.35));
  const limit = Math.max(1, Math.min(20, params.limit ?? 6));

  const { data, error } = await supabase.rpc("match_approved_policy_chunks", {
    query_embedding: embeddingVector,
    filter_categories:
      params.categories && params.categories.length > 0
        ? params.categories
        : null,
    match_threshold: threshold,
    match_count: limit,
    expected_embedding_model: embeddingModel,
  });

  if (error) {
    return {
      status: "unavailable",
      chunks: [],
      reason: "policy_retrieval_query_failed",
    };
  }

  const chunks: RetrievedPolicyChunk[] = (data ?? []).map((row) => ({
    chunkId: row.chunk_id,
    sourceId: row.source_id,
    controlId: row.control_id,
    sectionRef: row.section_ref,
    title: row.title,
    content: row.content,
    category: row.category,
    sourceTitle: row.source_title,
    sourceType: row.source_type,
    publisher: row.publisher,
    sourceUrl: row.source_url,
    versionLabel: row.version_label,
    similarity: row.similarity,
  }));

  if (chunks.length === 0) {
    return { status: "empty", chunks: [] };
  }

  return { status: "ok", chunks };
}

export interface ApprovedPolicyControlView {
  chunkId: string;
  controlId: string;
  sectionRef: string;
  title: string;
  content: string;
  category: string;
  sourceTitle: string;
  sourceType: "official" | "internal" | "engineering_guidance";
  publisher: string | null;
  sourceUrl: string | null;
  versionLabel: string | null;
  verifiedAt: string | null;
}

export interface ApprovedPolicyLibraryResult {
  pack: {
    id: string;
    name: string;
    version: string;
    description: string | null;
  } | null;
  controls: ApprovedPolicyControlView[];
}

/**
 * List approved policy pack metadata and approved control chunks only.
 */
export async function listApprovedPolicies(
  supabase: AppSupabaseClient,
  category?: string,
): Promise<ApprovedPolicyLibraryResult> {
  const { data: packs, error: packErr } = await supabase
    .from("policy_packs")
    .select("id, name, version, description")
    .eq("status", "approved")
    .order("created_at", { ascending: false })
    .limit(1);

  if (packErr) {
    throw new Error("Failed to load approved policy pack.");
  }

  const pack = packs?.[0] ?? null;
  if (!pack) {
    return { pack: null, controls: [] };
  }

  const { data: sources, error: sourceErr } = await supabase
    .from("policy_sources")
    .select(
      "id, title, source_type, publisher, source_url, version_label, verified_at",
    )
    .eq("policy_pack_id", pack.id);

  if (sourceErr) {
    throw new Error("Failed to load policy sources.");
  }

  const sourceList = sources ?? [];
  if (sourceList.length === 0) {
    return { pack, controls: [] };
  }

  const sourceMap = new Map(sourceList.map((s) => [s.id, s]));
  let chunkQuery = supabase
    .from("policy_chunks")
    .select("id, source_id, control_id, section_ref, title, content, category")
    .in(
      "source_id",
      sourceList.map((s) => s.id),
    )
    .eq("is_approved", true)
    .order("control_id", { ascending: true });

  if (category) {
    chunkQuery = chunkQuery.eq("category", category);
  }

  const { data: chunks, error: chunkErr } = await chunkQuery;
  if (chunkErr) {
    throw new Error("Failed to load approved policy controls.");
  }

  const controls: ApprovedPolicyControlView[] = (chunks ?? []).map((chunk) => {
    const src = sourceMap.get(chunk.source_id);
    return {
      chunkId: chunk.id,
      controlId: chunk.control_id,
      sectionRef: chunk.section_ref,
      title: chunk.title,
      content: chunk.content,
      category: chunk.category,
      sourceTitle: src?.title ?? "AegisSpec Policy Source",
      sourceType: src?.source_type ?? "internal",
      publisher: src?.publisher ?? null,
      sourceUrl: src?.source_url ?? null,
      versionLabel: src?.version_label ?? pack.version,
      verifiedAt: src?.verified_at ?? null,
    };
  });

  return { pack, controls };
}
