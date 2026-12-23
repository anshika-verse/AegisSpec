-- Milestone 8: Transactional persistence of review summary, findings, and citations.

CREATE OR REPLACE FUNCTION public.persist_review_results(
  p_review_id UUID,
  p_summary JSONB,
  p_policy_pack_version TEXT,
  p_model_provider TEXT,
  p_model_name TEXT,
  p_prompt_version TEXT,
  p_findings JSONB
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_item JSONB;
  v_finding_id UUID;
  v_chunk_id UUID;
  v_count INTEGER := 0;
BEGIN
  UPDATE public.pull_request_reviews
  SET
    status = 'completed',
    summary = COALESCE(p_summary, '{}'::jsonb),
    policy_pack_version = p_policy_pack_version,
    model_provider = p_model_provider,
    model_name = p_model_name,
    prompt_version = p_prompt_version,
    completed_at = NOW(),
    error_code = NULL,
    error_message_safe = NULL,
    updated_at = NOW()
  WHERE id = p_review_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'pull_request_reviews row % not found', p_review_id;
  END IF;

  -- Remove stale findings from earlier runs of the same head_sha that are no longer emitted,
  -- while preserving human disposition for matching fingerprints via UPSERT below.
  DELETE FROM public.findings f
  WHERE f.review_id = p_review_id
    AND NOT EXISTS (
      SELECT 1
      FROM jsonb_array_elements(COALESCE(p_findings, '[]'::jsonb)) AS elem
      WHERE elem ->> 'fingerprint' = f.fingerprint
    );

  FOR v_item IN SELECT * FROM jsonb_array_elements(COALESCE(p_findings, '[]'::jsonb))
  LOOP
    INSERT INTO public.findings (
      review_id,
      fingerprint,
      title,
      description,
      severity,
      confidence,
      category,
      file_path,
      start_line,
      end_line,
      evidence_redacted,
      reasoning_summary,
      remediation,
      verification_status,
      disposition
    )
    VALUES (
      p_review_id,
      v_item ->> 'fingerprint',
      v_item ->> 'title',
      v_item ->> 'description',
      v_item ->> 'severity',
      (v_item ->> 'confidence')::INTEGER,
      v_item ->> 'category',
      v_item ->> 'filePath',
      NULLIF(v_item ->> 'startLine', '')::INTEGER,
      NULLIF(v_item ->> 'endLine', '')::INTEGER,
      v_item ->> 'evidenceRedacted',
      v_item ->> 'reasoningSummary',
      v_item ->> 'remediation',
      v_item ->> 'verificationStatus',
      'open'
    )
    ON CONFLICT (review_id, fingerprint) DO UPDATE
    SET
      title = EXCLUDED.title,
      description = EXCLUDED.description,
      severity = EXCLUDED.severity,
      confidence = EXCLUDED.confidence,
      category = EXCLUDED.category,
      file_path = EXCLUDED.file_path,
      start_line = EXCLUDED.start_line,
      end_line = EXCLUDED.end_line,
      evidence_redacted = EXCLUDED.evidence_redacted,
      reasoning_summary = EXCLUDED.reasoning_summary,
      remediation = EXCLUDED.remediation,
      verification_status = EXCLUDED.verification_status,
      updated_at = NOW()
    RETURNING id INTO v_finding_id;

    DELETE FROM public.finding_citations WHERE finding_id = v_finding_id;

    v_chunk_id := NULLIF(v_item #>> '{citation,policyChunkId}', '')::UUID;
    IF v_chunk_id IS NOT NULL THEN
      INSERT INTO public.finding_citations (
        finding_id,
        policy_chunk_id,
        quoted_excerpt,
        relevance_note
      )
      SELECT
        v_finding_id,
        pc.id,
        v_item #>> '{citation,quotedExcerpt}',
        v_item #>> '{citation,relevanceNote}'
      FROM public.policy_chunks pc
      WHERE pc.id = v_chunk_id
        AND pc.is_approved = TRUE;
    END IF;

    v_count := v_count + 1;
  END LOOP;

  RETURN v_count;
END;
$$;
