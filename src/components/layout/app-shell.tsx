"use client";

import { useState, useEffect, type ReactNode } from "react";
import Link from "next/link";
import { Menu, ShieldCheck } from "lucide-react";
import { Sidebar, type SidebarUserSummary } from "@/components/layout/sidebar";

interface AppShellProps {
  user: SidebarUserSummary | null;
  connectedRepoCount: number;
  children: ReactNode;
}

export function AppShell({
  user,
  connectedRepoCount,
  children,
}: AppShellProps) {
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    if (!mobileOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMobileOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mobileOpen]);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-md focus:bg-teal-700 focus:px-3 focus:py-2 focus:text-sm focus:font-medium focus:text-white"
      >
        Skip to main content
      </a>

      <div className="flex min-h-screen">
        {/* Desktop Sidebar */}
        <aside className="hidden w-64 shrink-0 border-r border-slate-200 bg-white lg:block">
          <div className="sticky top-0 h-screen">
            <Sidebar user={user} />
          </div>
        </aside>

        {/* Mobile Drawer */}
        {mobileOpen ? (
          <div className="fixed inset-0 z-40 flex lg:hidden">
            <div
              className="fixed inset-0 bg-slate-950/40"
              aria-hidden="true"
              onClick={() => setMobileOpen(false)}
            />
            <div
              id="mobile-nav-drawer"
              className="relative z-10 w-64 max-w-[85vw] border-r border-slate-200 bg-white shadow-xl"
            >
              <Sidebar
                user={user}
                showClose
                onClose={() => setMobileOpen(false)}
                onNavigate={() => setMobileOpen(false)}
              />
            </div>
          </div>
        ) : null}

        {/* Main Column */}
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-20 flex h-16 items-center justify-between border-b border-slate-200 bg-white/95 px-4 backdrop-blur-xs sm:px-6">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setMobileOpen(true)}
                aria-label="Open navigation menu"
                aria-expanded={mobileOpen}
                aria-controls="mobile-nav-drawer"
                className="rounded-md p-2 text-slate-600 hover:bg-slate-100 hover:text-slate-900 lg:hidden"
              >
                <Menu className="h-5 w-5" aria-hidden="true" />
              </button>
              <Link
                href="/"
                className="flex items-center gap-2 font-semibold text-slate-900 lg:hidden"
              >
                <ShieldCheck
                  className="h-5 w-5 text-teal-700"
                  aria-hidden="true"
                />
                <span>AegisSpec</span>
              </Link>
              <span className="hidden text-xs font-medium text-slate-500 sm:inline">
                Evidence-backed security &amp; compliance PR reviews
              </span>
            </div>

            <div className="flex items-center gap-3">
              <Link
                href="/settings"
                className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
              >
                <span
                  className={`h-2 w-2 rounded-full ${
                    connectedRepoCount > 0 ? "bg-emerald-500" : "bg-slate-400"
                  }`}
                  aria-hidden="true"
                />
                {connectedRepoCount === 0
                  ? "No repo connected"
                  : connectedRepoCount === 1
                    ? "1 repo connected"
                    : `${connectedRepoCount} repos connected`}
              </Link>
            </div>
          </header>

          <main
            id="main-content"
            className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 lg:px-8"
          >
            {children}
          </main>
        </div>
      </div>
    </div>
  );
}
