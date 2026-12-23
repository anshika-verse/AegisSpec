-- AegisSpec Initial Schema (Milestone 2)
-- Matches DATABASE.md specifications. Vector index is deferred until embedding model
-- confirmation in Milestone 6 per INTEGRATION.md.

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS vector;

-- Automatically keep updated_at current on row modification
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

-- 1. profiles (1:1 with auth.users)
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  display_name TEXT NULL,
  avatar_url TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TRIGGER set_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- Automatically provision a profile row when a new auth user signs in
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, display_name, avatar_url)
  VALUES (
    NEW.id,
    COALESCE(
      NEW.raw_user_meta_data ->> 'user_name',
      NEW.raw_user_meta_data ->> 'preferred_username',
      NEW.raw_user_meta_data ->> 'full_name',
      NEW.raw_user_meta_data ->> 'name'
    ),
    NEW.raw_user_meta_data ->> 'avatar_url'
  )
  ON CONFLICT (id) DO UPDATE
  SET
    display_name = COALESCE(EXCLUDED.display_name, public.profiles.display_name),
    avatar_url = COALESCE(EXCLUDED.avatar_url, public.profiles.avatar_url),
    updated_at = NOW();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_user();

-- 2. github_installations (never stores installation access tokens)
CREATE TABLE IF NOT EXISTS public.github_installations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  github_installation_id BIGINT UNIQUE NOT NULL,
  account_login TEXT NOT NULL,
  account_type TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended', 'removed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_github_installations_owner
  ON public.github_installations (owner_user_id);

CREATE TRIGGER set_github_installations_updated_at
  BEFORE UPDATE ON public.github_installations
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- 3. repositories
CREATE TABLE IF NOT EXISTS public.repositories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  installation_id UUID NOT NULL REFERENCES public.github_installations(id) ON DELETE CASCADE,
  github_repo_id BIGINT UNIQUE NOT NULL,
  full_name TEXT NOT NULL,
  default_branch TEXT,
  is_private BOOLEAN NOT NULL DEFAULT FALSE,
  connected_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_repositories_installation
  ON public.repositories (installation_id);

CREATE TRIGGER set_repositories_updated_at
  BEFORE UPDATE ON public.repositories
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- 4. policy_packs
CREATE TABLE IF NOT EXISTS public.policy_packs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  version TEXT NOT NULL,
  description TEXT,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'approved', 'retired')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (name, version)
);

-- 5. policy_sources
CREATE TABLE IF NOT EXISTS public.policy_sources (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  policy_pack_id UUID NOT NULL REFERENCES public.policy_packs(id) ON DELETE CASCADE,
  source_type TEXT NOT NULL CHECK (source_type IN ('official', 'internal', 'engineering_guidance')),
  title TEXT NOT NULL,
  publisher TEXT,
  source_url TEXT,
  version_label TEXT,
  published_at DATE NULL,
  retrieved_at TIMESTAMPTZ,
  license_or_usage_note TEXT,
  verified_by TEXT,
  verified_at TIMESTAMPTZ,
  content_hash TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_policy_sources_pack
  ON public.policy_sources (policy_pack_id);

-- 6. policy_chunks
CREATE TABLE IF NOT EXISTS public.policy_chunks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source_id UUID NOT NULL REFERENCES public.policy_sources(id) ON DELETE CASCADE,
  control_id TEXT NOT NULL,
  section_ref TEXT NOT NULL,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  category TEXT NOT NULL,
  embedding VECTOR(1536),
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  is_approved BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_policy_chunks_control_id
  ON public.policy_chunks (control_id);
CREATE INDEX IF NOT EXISTS idx_policy_chunks_category
  ON public.policy_chunks (category);
CREATE INDEX IF NOT EXISTS idx_policy_chunks_source_id
  ON public.policy_chunks (source_id);

-- 7. pull_request_reviews
CREATE TABLE IF NOT EXISTS public.pull_request_reviews (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  repository_id UUID NOT NULL REFERENCES public.repositories(id) ON DELETE CASCADE,
  github_pr_number INTEGER NOT NULL,
  github_pr_id BIGINT,
  head_sha TEXT NOT NULL,
  base_sha TEXT,
  title TEXT,
  author_login TEXT,
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'analyzing', 'completed', 'failed', 'cancelled')),
  summary JSONB NOT NULL DEFAULT '{}'::jsonb,
  policy_pack_version TEXT,
  model_provider TEXT,
  model_name TEXT,
  prompt_version TEXT,
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  error_code TEXT,
  error_message_safe TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (repository_id, github_pr_number, head_sha)
);

CREATE INDEX IF NOT EXISTS idx_pull_request_reviews_repository
  ON public.pull_request_reviews (repository_id, updated_at DESC);

CREATE TRIGGER set_pull_request_reviews_updated_at
  BEFORE UPDATE ON public.pull_request_reviews
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- 8. findings
CREATE TABLE IF NOT EXISTS public.findings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  review_id UUID NOT NULL REFERENCES public.pull_request_reviews(id) ON DELETE CASCADE,
  fingerprint TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  severity TEXT NOT NULL CHECK (severity IN ('critical', 'high', 'medium', 'low', 'info')),
  confidence INTEGER NOT NULL CHECK (confidence BETWEEN 0 AND 100),
  category TEXT,
  file_path TEXT,
  start_line INTEGER,
  end_line INTEGER,
  evidence_redacted TEXT,
  reasoning_summary TEXT,
  remediation TEXT,
  verification_status TEXT NOT NULL CHECK (verification_status IN ('verified', 'rejected', 'uncertain')),
  disposition TEXT NOT NULL DEFAULT 'open' CHECK (disposition IN ('open', 'valid', 'false_positive', 'accepted_risk', 'resolved')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (review_id, fingerprint)
);

CREATE INDEX IF NOT EXISTS idx_findings_review
  ON public.findings (review_id);

CREATE TRIGGER set_findings_updated_at
  BEFORE UPDATE ON public.findings
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- 9. finding_citations
CREATE TABLE IF NOT EXISTS public.finding_citations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  finding_id UUID NOT NULL REFERENCES public.findings(id) ON DELETE CASCADE,
  policy_chunk_id UUID NOT NULL REFERENCES public.policy_chunks(id),
  quoted_excerpt TEXT,
  relevance_note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_finding_citations_finding
  ON public.finding_citations (finding_id);

-- 10. webhook_deliveries
CREATE TABLE IF NOT EXISTS public.webhook_deliveries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  github_delivery_id TEXT UNIQUE NOT NULL,
  event_type TEXT NOT NULL,
  action TEXT,
  repository_github_id BIGINT,
  payload_hash TEXT,
  processing_status TEXT NOT NULL CHECK (processing_status IN ('received', 'queued', 'processed', 'failed', 'ignored')),
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  processed_at TIMESTAMPTZ,
  safe_error TEXT
);

-- 11. analysis_jobs
CREATE TABLE IF NOT EXISTS public.analysis_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  review_id UUID NOT NULL REFERENCES public.pull_request_reviews(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'succeeded', 'failed', 'dead_letter')),
  attempt_count INTEGER NOT NULL DEFAULT 0,
  available_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  locked_at TIMESTAMPTZ,
  locked_by TEXT,
  last_error_safe TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_analysis_jobs_claim
  ON public.analysis_jobs (status, available_at);

CREATE TRIGGER set_analysis_jobs_updated_at
  BEFORE UPDATE ON public.analysis_jobs
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- 12. audit_events (append-only from trusted server logic)
CREATE TABLE IF NOT EXISTS public.audit_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  installation_id UUID REFERENCES public.github_installations(id) ON DELETE SET NULL,
  repository_id UUID REFERENCES public.repositories(id) ON DELETE SET NULL,
  review_id UUID REFERENCES public.pull_request_reviews(id) ON DELETE SET NULL,
  finding_id UUID REFERENCES public.findings(id) ON DELETE SET NULL,
  actor_type TEXT NOT NULL CHECK (actor_type IN ('user', 'system', 'github')),
  actor_id TEXT,
  event_type TEXT NOT NULL,
  details_redacted JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_events_installation_created
  ON public.audit_events (installation_id, created_at DESC);
