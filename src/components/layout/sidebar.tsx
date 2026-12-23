"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  ShieldCheck,
  LayoutDashboard,
  GitPullRequest,
  BookOpen,
  History,
  Settings,
  LogIn,
  X,
} from "lucide-react";
import { SignOutButton } from "@/components/auth/signout-button";

const NAV_ITEMS = [
  { href: "/", label: "Dashboard", icon: LayoutDashboard },
  { href: "/reviews", label: "PR Reviews", icon: GitPullRequest },
  { href: "/policies", label: "Policy Library", icon: BookOpen },
  { href: "/audit", label: "Audit History", icon: History },
  { href: "/settings", label: "Integrations", icon: Settings },
];

export interface SidebarUserSummary {
  displayName: string;
}

interface SidebarProps {
  user: SidebarUserSummary | null;
  onNavigate?: () => void;
  showClose?: boolean;
  onClose?: () => void;
}

export function Sidebar({
  user,
  onNavigate,
  showClose = false,
  onClose,
}: SidebarProps) {
  const pathname = usePathname();

  return (
    <div className="flex h-full flex-col justify-between bg-white">
      <div>
        <div className="flex h-16 items-center justify-between border-b border-slate-200 px-5">
          <Link
            href="/"
            onClick={onNavigate}
            className="flex items-center gap-2.5 text-slate-900"
          >
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-teal-700 text-white">
              <ShieldCheck className="h-5 w-5" aria-hidden="true" />
            </span>
            <span className="text-base font-semibold tracking-tight">
              AegisSpec
            </span>
          </Link>
          {showClose && onClose ? (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close navigation menu"
              className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 lg:hidden"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          ) : null}
        </div>

        <nav aria-label="Primary navigation" className="space-y-1 p-3">
          {NAV_ITEMS.map((item) => {
            const isActive =
              item.href === "/"
                ? pathname === "/"
                : pathname.startsWith(item.href);
            const Icon = item.icon;

            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={onNavigate}
                aria-current={isActive ? "page" : undefined}
                className={`flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition ${
                  isActive
                    ? "bg-teal-50 text-teal-900"
                    : "text-slate-700 hover:bg-slate-100 hover:text-slate-900"
                }`}
              >
                <Icon
                  className={`h-4 w-4 ${
                    isActive ? "text-teal-700" : "text-slate-500"
                  }`}
                  aria-hidden="true"
                />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>
      </div>

      <div className="space-y-3 border-t border-slate-200 p-4">
        {user ? (
          <div className="space-y-2">
            <p className="truncate text-xs font-medium text-slate-700">
              Signed in as <span className="text-slate-900">{user.displayName}</span>
            </p>
            <SignOutButton />
          </div>
        ) : (
          <Link
            href="/sign-in"
            onClick={onNavigate}
            className="flex w-full items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-800 transition hover:bg-slate-50"
          >
            <LogIn className="h-4 w-4 text-slate-600" aria-hidden="true" />
            <span>Sign in</span>
          </Link>
        )}
        <p className="text-xs leading-relaxed text-slate-500">
          Assistive review tool. Outputs are proposals requiring human
          verification, not legal compliance certification.
        </p>
      </div>
    </div>
  );
}
