"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  FolderGit2,
  RefreshCw,
  Trash2,
  ExternalLink,
  Lock,
  Globe,
} from "lucide-react";
import type {
  ConnectedInstallationItem,
  ConnectedRepositoryItem,
} from "@/lib/db/installations";
import { EmptyState } from "@/components/ui/empty-state";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";

interface RepositoriesPanelProps {
  githubAppConfigured: boolean;
  githubAppSlugSet: boolean;
  installations: ConnectedInstallationItem[];
  initialRepositories: ConnectedRepositoryItem[];
}

export function RepositoriesPanel({
  githubAppConfigured,
  githubAppSlugSet,
  installations,
  initialRepositories,
}: RepositoriesPanelProps) {
  const router = useRouter();
  const [repositories, setRepositories] = useState(initialRepositories);
  const [syncing, setSyncing] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [pendingDisconnect, setPendingDisconnect] =
    useState<ConnectedRepositoryItem | null>(null);

  const canInstall = githubAppConfigured && githubAppSlugSet;

  async function handleSync() {
    if (syncing) return;
    setSyncing(true);
    setErrorMessage(null);
    setMessage(null);

    try {
      const res = await fetch("/api/repositories/sync", { method: "POST" });
      if (!res.ok) {
        setErrorMessage("Could not sync repositories from GitHub.");
        return;
      }
      const listRes = await fetch("/api/repositories");
      if (listRes.ok) {
        const json = (await listRes.json()) as {
          data: { repositories: ConnectedRepositoryItem[] };
        };
        setRepositories(json.data.repositories);
      }
      setMessage("Repositories synced from GitHub.");
      router.refresh();
    } catch {
      setErrorMessage("Network error while syncing repositories.");
    } finally {
      setSyncing(false);
    }
  }

  async function confirmDisconnect() {
    if (!pendingDisconnect) return;
    const target = pendingDisconnect;
    setPendingDisconnect(null);
    setErrorMessage(null);
    setMessage(null);

    try {
      const res = await fetch(`/api/repositories/${target.id}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        setErrorMessage("Could not disconnect repository.");
        return;
      }
      setRepositories((prev) => prev.filter((r) => r.id !== target.id));
      setMessage(`Disconnected ${target.fullName}.`);
      router.refresh();
    } catch {
      setErrorMessage("Network error while disconnecting repository.");
    }
  }

  return (
    <section
      aria-labelledby="connected-repos-heading"
      className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-xs"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2
            id="connected-repos-heading"
            className="text-base font-semibold text-slate-900"
          >
            Connected repositories
          </h2>
          <p className="mt-0.5 text-xs text-slate-600">
            Install the AegisSpec GitHub App on a dedicated test repository.
            Installation tokens are minted short-lived in memory and never
            stored.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {installations.length > 0 ? (
            <button
              type="button"
              onClick={handleSync}
              disabled={syncing}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-60"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`}
                aria-hidden="true"
              />
              {syncing ? "Syncing..." : "Sync repositories"}
            </button>
          ) : null}

          {canInstall ? (
            <a
              href="/api/github/install?returnTo=%2Fsettings"
              className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-medium text-white shadow-xs transition hover:bg-teal-800"
            >
              Connect GitHub App
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          ) : (
            <span className="rounded-lg border border-slate-200 bg-slate-100 px-3 py-2 text-xs font-medium text-slate-600">
              Set GITHUB_APP_ID, GITHUB_APP_SLUG &amp; PRIVATE_KEY to install
            </span>
          )}
        </div>
      </div>

      {message ? (
        <p
          role="status"
          className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800"
        >
          {message}
        </p>
      ) : null}

      {errorMessage ? (
        <p
          role="alert"
          className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800"
        >
          {errorMessage}
        </p>
      ) : null}

      {repositories.length === 0 ? (
        <EmptyState
          icon={FolderGit2}
          title="No test repositories connected"
          description="Use Connect GitHub App above to authorize a dedicated test repository with least-privilege permissions."
        />
      ) : (
        <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200">
          {repositories.map((repo) => (
            <li
              key={repo.id}
              className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  {repo.isPrivate ? (
                    <Lock
                      className="h-3.5 w-3.5 shrink-0 text-slate-500"
                      aria-hidden="true"
                    />
                  ) : (
                    <Globe
                      className="h-3.5 w-3.5 shrink-0 text-slate-500"
                      aria-hidden="true"
                    />
                  )}
                  <span className="truncate text-sm font-medium text-slate-900">
                    {repo.fullName}
                  </span>
                  <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-800">
                    {repo.installationStatus}
                  </span>
                </div>
                <p className="mt-1 text-xs text-slate-500">
                  Default branch: {repo.defaultBranch ?? "main"} · GitHub Repo #
                  {repo.githubRepoId}
                </p>
              </div>

              <button
                type="button"
                onClick={() => setPendingDisconnect(repo)}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-rose-50 hover:text-rose-800"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                Disconnect
              </button>
            </li>
          ))}
        </ul>
      )}

      <ConfirmDialog
        open={pendingDisconnect !== null}
        title="Disconnect repository?"
        description={
          pendingDisconnect
            ? `Remove ${pendingDisconnect.fullName} and its associated review records from AegisSpec? You can re-sync it anytime from GitHub.`
            : ""
        }
        confirmLabel="Disconnect"
        onConfirm={confirmDisconnect}
        onCancel={() => setPendingDisconnect(null)}
      />
    </section>
  );
}
