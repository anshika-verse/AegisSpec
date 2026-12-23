-- AegisSpec Row Level Security Policies (Milestone 2)
-- Enforces strict tenant isolation across installations, repositories, reviews, findings, and audit history.

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.github_installations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.repositories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.policy_packs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.policy_sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.policy_chunks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pull_request_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.findings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.finding_citations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.webhook_deliveries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.analysis_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_events ENABLE ROW LEVEL SECURITY;

-- profiles: owner-only read/insert/update
CREATE POLICY profiles_select_own ON public.profiles
  FOR SELECT TO authenticated
  USING (id = auth.uid());

CREATE POLICY profiles_insert_own ON public.profiles
  FOR INSERT TO authenticated
  WITH CHECK (id = auth.uid());

CREATE POLICY profiles_update_own ON public.profiles
  FOR UPDATE TO authenticated
  USING (id = auth.uid())
  WITH CHECK (id = auth.uid());

-- github_installations: owner-only access
CREATE POLICY installations_select_own ON public.github_installations
  FOR SELECT TO authenticated
  USING (owner_user_id = auth.uid());

CREATE POLICY installations_insert_own ON public.github_installations
  FOR INSERT TO authenticated
  WITH CHECK (owner_user_id = auth.uid());

CREATE POLICY installations_update_own ON public.github_installations
  FOR UPDATE TO authenticated
  USING (owner_user_id = auth.uid())
  WITH CHECK (owner_user_id = auth.uid());

CREATE POLICY installations_delete_own ON public.github_installations
  FOR DELETE TO authenticated
  USING (owner_user_id = auth.uid());

-- repositories: scoped through github_installations.owner_user_id
CREATE POLICY repositories_select_own ON public.repositories
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.github_installations gi
      WHERE gi.id = repositories.installation_id
        AND gi.owner_user_id = auth.uid()
    )
  );

CREATE POLICY repositories_delete_own ON public.repositories
  FOR DELETE TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.github_installations gi
      WHERE gi.id = repositories.installation_id
        AND gi.owner_user_id = auth.uid()
    )
  );

-- pull_request_reviews: scoped through repository -> installation ownership
CREATE POLICY reviews_select_own ON public.pull_request_reviews
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.repositories r
      JOIN public.github_installations gi ON gi.id = r.installation_id
      WHERE r.id = pull_request_reviews.repository_id
        AND gi.owner_user_id = auth.uid()
    )
  );

-- findings: scoped through review -> repository -> installation ownership
CREATE POLICY findings_select_own ON public.findings
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.pull_request_reviews prr
      JOIN public.repositories r ON r.id = prr.repository_id
      JOIN public.github_installations gi ON gi.id = r.installation_id
      WHERE prr.id = findings.review_id
        AND gi.owner_user_id = auth.uid()
    )
  );

CREATE POLICY findings_update_own ON public.findings
  FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.pull_request_reviews prr
      JOIN public.repositories r ON r.id = prr.repository_id
      JOIN public.github_installations gi ON gi.id = r.installation_id
      WHERE prr.id = findings.review_id
        AND gi.owner_user_id = auth.uid()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.pull_request_reviews prr
      JOIN public.repositories r ON r.id = prr.repository_id
      JOIN public.github_installations gi ON gi.id = r.installation_id
      WHERE prr.id = findings.review_id
        AND gi.owner_user_id = auth.uid()
    )
  );

-- finding_citations: scoped through finding -> review -> repository -> installation ownership
CREATE POLICY finding_citations_select_own ON public.finding_citations
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.findings f
      JOIN public.pull_request_reviews prr ON prr.id = f.review_id
      JOIN public.repositories r ON r.id = prr.repository_id
      JOIN public.github_installations gi ON gi.id = r.installation_id
      WHERE f.id = finding_citations.finding_id
        AND gi.owner_user_id = auth.uid()
    )
  );

-- policy_packs / policy_sources / policy_chunks:
-- Authenticated users may read ONLY approved policy records. No user-level writes.
CREATE POLICY policy_packs_select_approved ON public.policy_packs
  FOR SELECT TO authenticated
  USING (status = 'approved');

CREATE POLICY policy_sources_select_approved ON public.policy_sources
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.policy_packs pp
      WHERE pp.id = policy_sources.policy_pack_id
        AND pp.status = 'approved'
    )
  );

CREATE POLICY policy_chunks_select_approved ON public.policy_chunks
  FOR SELECT TO authenticated
  USING (
    is_approved = TRUE
    AND EXISTS (
      SELECT 1
      FROM public.policy_sources ps
      JOIN public.policy_packs pp ON pp.id = ps.policy_pack_id
      WHERE ps.id = policy_chunks.source_id
        AND pp.status = 'approved'
    )
  );

-- audit_events: read-only for installation owners; writes happen strictly server-side
CREATE POLICY audit_events_select_own ON public.audit_events
  FOR SELECT TO authenticated
  USING (
    installation_id IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.github_installations gi
      WHERE gi.id = audit_events.installation_id
        AND gi.owner_user_id = auth.uid()
    )
  );

-- webhook_deliveries and analysis_jobs intentionally have NO authenticated/anon policies;
-- only the server-side service_role key may access them.
