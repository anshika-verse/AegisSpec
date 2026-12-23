-- Milestone 6: pgvector cosine index (1536 dims) and approved-only similarity retrieval RPC.

CREATE INDEX IF NOT EXISTS idx_policy_chunks_embedding_hnsw
  ON public.policy_chunks
  USING hnsw (embedding vector_cosine_ops);

CREATE OR REPLACE FUNCTION public.match_approved_policy_chunks(
  query_embedding VECTOR(1536),
  filter_categories TEXT[] DEFAULT NULL,
  match_threshold DOUBLE PRECISION DEFAULT 0.35,
  match_count INTEGER DEFAULT 6,
  expected_embedding_model TEXT DEFAULT NULL
)
RETURNS TABLE (
  chunk_id UUID,
  source_id UUID,
  control_id TEXT,
  section_ref TEXT,
  title TEXT,
  content TEXT,
  category TEXT,
  source_title TEXT,
  source_type TEXT,
  publisher TEXT,
  source_url TEXT,
  version_label TEXT,
  similarity DOUBLE PRECISION
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT
    pc.id AS chunk_id,
    ps.id AS source_id,
    pc.control_id,
    pc.section_ref,
    pc.title,
    pc.content,
    pc.category,
    ps.title AS source_title,
    ps.source_type,
    ps.publisher,
    ps.source_url,
    ps.version_label,
    (1 - (pc.embedding <=> query_embedding))::DOUBLE PRECISION AS similarity
  FROM public.policy_chunks pc
  JOIN public.policy_sources ps ON ps.id = pc.source_id
  JOIN public.policy_packs pp ON pp.id = ps.policy_pack_id
  WHERE pp.status = 'approved'
    AND pc.is_approved = TRUE
    AND pc.embedding IS NOT NULL
    AND (
      filter_categories IS NULL
      OR array_length(filter_categories, 1) IS NULL
      OR pc.category = ANY(filter_categories)
    )
    AND (
      expected_embedding_model IS NULL
      OR pc.metadata ->> 'embedding_model' = expected_embedding_model
    )
    AND (1 - (pc.embedding <=> query_embedding)) >= match_threshold
  ORDER BY pc.embedding <=> query_embedding ASC
  LIMIT LEAST(GREATEST(match_count, 1), 20);
$$;
