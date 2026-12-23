import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";
import { AppShell } from "@/components/layout/app-shell";
import { requireAuthenticatedUser } from "@/lib/supabase/server";
import { listConnectedRepositoriesForUser } from "@/lib/db/installations";

export const metadata: Metadata = {
  title: "AegisSpec — Evidence-Backed PR Security Reviews",
  description:
    "Human-supervised pull request auditing grounded in approved policy controls and verifiable code evidence.",
};

export default async function RootLayout({
  children,
}: {
  children: ReactNode;
}) {
  const auth = await requireAuthenticatedUser();
  const user = auth?.user ?? null;

  let connectedRepoCount = 0;
  if (auth) {
    try {
      const repoData = await listConnectedRepositoriesForUser(
        auth.supabase,
        auth.user.id,
      );
      connectedRepoCount = repoData.repositories.length;
    } catch {
      connectedRepoCount = 0;
    }
  }

  const displayName =
    (typeof user?.user_metadata?.user_name === "string"
      ? user.user_metadata.user_name
      : null) ??
    (typeof user?.user_metadata?.preferred_username === "string"
      ? user.user_metadata.preferred_username
      : null) ??
    user?.email ??
    "GitHub user";

  return (
    <html lang="en">
      <body>
        <AppShell
          user={user ? { displayName } : null}
          connectedRepoCount={connectedRepoCount}
        >
          {children}
        </AppShell>
      </body>
    </html>
  );
}
