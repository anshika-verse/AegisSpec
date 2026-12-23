-- Milestone 4: Idempotent active-job uniqueness and atomic job claiming with lease expiration.

-- Prevent duplicate active jobs for the same pull_request_reviews row.
CREATE UNIQUE INDEX IF NOT EXISTS idx_analysis_jobs_one_active_per_review
  ON public.analysis_jobs (review_id)
  WHERE status IN ('queued', 'running');

-- Atomically claim one queued/retryable job or an expired running lease.
CREATE OR REPLACE FUNCTION public.claim_next_analysis_job(
  p_worker_id TEXT,
  p_lease_seconds INTEGER DEFAULT 300,
  p_max_attempts INTEGER DEFAULT 3
)
RETURNS SETOF public.analysis_jobs
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_job_id UUID;
BEGIN
  SELECT aj.id
  INTO v_job_id
  FROM public.analysis_jobs aj
  WHERE (
    (aj.status IN ('queued', 'failed') AND aj.available_at <= NOW() AND aj.attempt_count < p_max_attempts)
    OR
    (aj.status = 'running' AND aj.locked_at < NOW() - make_interval(secs => p_lease_seconds) AND aj.attempt_count < p_max_attempts)
  )
  ORDER BY aj.available_at ASC, aj.created_at ASC
  LIMIT 1
  FOR UPDATE SKIP LOCKED;

  IF v_job_id IS NULL THEN
    RETURN;
  END IF;

  RETURN QUERY
  UPDATE public.analysis_jobs
  SET
    status = 'running',
    attempt_count = attempt_count + 1,
    locked_at = NOW(),
    locked_by = p_worker_id,
    updated_at = NOW()
  WHERE id = v_job_id
  RETURNING *;
END;
$$;
