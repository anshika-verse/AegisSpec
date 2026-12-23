# AegisSpec

**Evidence-backed security and compliance reviews for every pull request.**

AegisSpec is a GitHub-connected, human-supervised pull request auditor built with Next.js (App Router), TypeScript, Tailwind CSS, Supabase Postgres + `pgvector`, Octokit (GitHub App), and schema-validated AI analysis.

> **Disclaimer:** AegisSpec is an assistive review tool. It does not provide legal advice, certify regulatory compliance, or guarantee that code is secure.

---

## Core Architecture & Guarantees

- **Static diff inspection only**: Never executes PR code, comments, or shell commands derived from PR content.
- **Least-privilege GitHub App**: Requests `metadata: read`, `pull_requests: read`, and `checks: write` only (no `contents: write`, no auto-commits or auto-merges).
- **Immediate secret redaction**: Deterministic credential scanning runs before persistence, logging, or AI model submission.
- **Grounded policy retrieval**: Vector similarity search via `pgvector` filters strictly to `approved` policy packs and chunks (`is_approved = TRUE`), without fabricating citations when retrieval is empty or unavailable.
- **Separated Auditor + Verifier + Result Gate**: Candidate findings must map to real changed diff lines and an approved policy record; uncertain findings are routed to human review.
- **Human-in-the-loop & audit trail**: Disposition decisions (`valid`, `false_positive`, `accepted_risk`, `resolved`) require confirmation and record redacted, timestamped `audit_events`.
- **Suggestion-only remediation**: Read-only before/after proposals are scoped to `secret_hygiene` findings and cannot be applied automatically.

---

## Local Setup

### 1. Install dependencies

```bash
npm install
```

### 2. Configure environment variables

Copy `.env.example` to `.env.local` and fill in your credentials (never commit `.env.local`):

- **Supabase**: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`
- **Auth & GitHub App**: `AUTH_SECRET`, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `GITHUB_APP_ID`, `GITHUB_APP_SLUG`, `GITHUB_APP_PRIVATE_KEY`, `GITHUB_WEBHOOK_SECRET`
- **AI & Embeddings** (`openai` or `gemini`, 1536 dimensions): `AI_PROVIDER`, `AI_API_KEY`, `AI_MODEL`, `EMBEDDING_MODEL`
- **Worker**: `WORKER_SECRET` (at least 16 characters)

### 3. Apply Supabase migrations in order

Enable the `vector` (`pgvector`) extension in Supabase, then run the SQL migrations inside `supabase/migrations/`:

1. `0001_initial_schema.sql`
2. `0002_rls_policies.sql`
3. `0003_repositories_write_rls.sql`
4. `0004_claim_analysis_job.sql`
5. `0005_policy_vector_retrieval.sql`
6. `0006_persist_review_results.sql`

### 4. Seed the approved demo policy pack

```bash
npm run db:seed
```

### 5. Run development server and checks

```bash
npm run dev
npm run lint
npm run typecheck
npm test
npm run build
```

Health endpoint: `GET /api/health` (optional `?probe=1` performs a bounded DB connectivity check).

To trigger queued analysis jobs locally, send an authenticated `POST /api/worker/run` request with `Authorization: Bearer <WORKER_SECRET>`.

---

## Demo Kit

See [demo/README.md](./demo/README.md) for synthetic vulnerable and clean PR fixtures (`demo/vulnerable-pr/config.ts` and `demo/clean-pr/env.ts`) designed for a dedicated test repository.

---

## Known Limitations

- **MVP Policy Scope**: Includes one original engineering policy pack (`AegisSpec Core Engineering Controls` v1.0.0) covering secret hygiene, access control, sensitive-data logging, transport/storage, and input/error handling.
- **Remediation Proposals**: Before/after patch previews are scoped exclusively to `secret_hygiene` findings and require manual review and application.
- **Worker Execution**: Uses a database-backed `analysis_jobs` table triggered via `POST /api/worker/run`; long-running production workloads exceeding serverless function timeouts should invoke this endpoint on a scheduler or dedicated worker host.
- **Rate Limiting**: Mutation rate limiting uses per-instance in-memory windows (`checkMutationRateLimit`), which resets on cold starts.
- **Optional P2 Items Deferred**: Email/SMS notifications, Sentry integration, and MCP server tools are intentionally deferred until post-MVP.
