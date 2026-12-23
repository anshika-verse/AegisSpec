-- Allow installation owners to sync/insert/update repositories under their own installations.
CREATE POLICY repositories_insert_own ON public.repositories
  FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.github_installations gi
      WHERE gi.id = repositories.installation_id
        AND gi.owner_user_id = auth.uid()
    )
  );

CREATE POLICY repositories_update_own ON public.repositories
  FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.github_installations gi
      WHERE gi.id = repositories.installation_id
        AND gi.owner_user_id = auth.uid()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.github_installations gi
      WHERE gi.id = repositories.installation_id
        AND gi.owner_user_id = auth.uid()
    )
  );
