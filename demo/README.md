# AegisSpec Synthetic Demo Kit

Use these synthetic files in a dedicated test GitHub repository to demonstrate AegisSpec safely without real credentials or personal data.

## Repeatable Demo Flow

1. Create a dedicated empty test GitHub repository (for example, `your-org/aegisspec-demo-repo`) with a `main` branch.
2. Sign in to AegisSpec with GitHub and install the AegisSpec GitHub App on that single test repository from `/settings`.
3. **Vulnerable PR (Synthetic)**:
   - Create branch `demo/synthetic-credential` and commit `demo/vulnerable-pr/config.ts`.
   - Open a PR against `main`.
   - Confirm webhook receipt (`202`), run worker (`POST /api/worker/run` with `WORKER_SECRET` if not triggered via cron), and inspect the GitHub Check Run (`action_required`) + dashboard link.
   - Open the finding to inspect the redacted excerpt (`[REDACTED:CREDENTIAL]`), `AEGIS-SEC-01` policy citation, suggestion-only before/after remediation proposal, and record a human disposition (`Valid` or `False positive`).
   - Open `/audit` to verify the timestamped, redacted audit event.
4. **Clean PR**:
   - Create branch `demo/clean-env-config` and commit `demo/clean-pr/env.ts`.
   - Open a PR against `main`.
   - Confirm Check Run finishes with `success` and zero high-severity findings.
