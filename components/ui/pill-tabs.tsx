"use client";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { cn } from "./cn";

export interface PillTab { href: string; label: string; count?: number }

/**
 * The single tab/filter pattern used across Snazzl: fully rounded pills, the active one filled
 * indigo. A tab is active when its path matches; with `matchQuery`, query strings must match too.
 */
export function PillTabs({ tabs, active, className, size = "md" }: { tabs: PillTab[]; active?: string; className?: string; size?: "sm" | "md" }) {
  const pathname = usePathname();
  const search = useSearchParams();
  const current = active ?? pathname + (search.toString() ? `?${search}` : "");
  const isActive = (href: string) => {
    if (active !== undefined) return href === active;
    if (href.includes("?")) return current === href;
    return pathname === href;
  };
  return (
    <nav className={cn("no-scrollbar -mx-1 flex gap-2 overflow-x-auto px-1 pb-1", className)}>
      {tabs.map((t) => {
        const on = isActive(t.href);
        return (
          <Link key={t.href} href={t.href} aria-current={on ? "page" : undefined}
            className={cn("inline-flex shrink-0 items-center gap-1.5 rounded-full border font-medium transition-colors",
              size === "sm" ? "h-8 px-3.5 text-[13px]" : "h-10 px-4 text-[13px]",
              on ? "border-accent-600 bg-accent-600 text-white" : "border-slate-200 bg-white text-slate-900 hover:border-slate-300")}>
            {t.label}
            {t.count !== undefined && <span className={cn("text-xs tabular-nums", on ? "text-white/80" : "text-slate-500")}>{t.count}</span>}
          </Link>
        );
      })}
    </nav>
  );
}
