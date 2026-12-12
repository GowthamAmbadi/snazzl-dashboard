"use client";
import { LogoMark } from "@/components/brand/logo";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { Bell, LogOut, Menu, X } from "lucide-react";
import { Avatar } from "@/components/ui/avatar";
import { cn } from "@/components/ui/cn";
import { ToastProvider } from "@/components/ui/toast";
import { SearchLauncher } from "@/components/shell/search";
import type { NavItem, NavSection } from "@/lib/nav";

function isActive(item: NavItem, pathname: string) {
  const prefixes = [item.href, ...(item.match ?? [])];
  return prefixes.some((p) => pathname === p || pathname.startsWith(p.endsWith("/") ? p : p + "/"));
}

/** Text-only sidebar with the lowercase wordmark (the sample's layout). */
export function AppShell({
  sections, user, unread, children,
}: {
  sections: NavSection[];
  user: { name: string; email: string; avatar: string | null; roleLabel: string };
  unread: number;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  // The drawer is open only for the page it was opened on, so navigating closes it.
  const [openOn, setOpenOn] = useState<string | null>(null);
  const open = openOn === pathname;
  const setOpen = (v: boolean) => setOpenOn(v ? pathname : null);
  // One active item: the most specific match wins (e.g. "My day" under "You" vs "My work").
  const all = sections.flatMap((s) => s.items);
  const activeHref = all.filter((i) => isActive(i, pathname))
    .sort((a, b) => Number(pathname === b.href) - Number(pathname === a.href) || b.href.length - a.href.length)[0]?.href;

  const nav = (inDrawer: boolean) => (
    <nav className="flex h-full flex-col px-3.5 py-6">
      <div className="mb-5 flex items-center justify-between px-3">
        <Link href="/" className="flex items-center gap-2 text-xl font-semibold tracking-tight text-slate-900" aria-label="Snazzl. home"><LogoMark bold className="h-8" /><span>Snazzl.</span></Link>
        {!inDrawer && <Link href="/notifications" className="relative rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900" aria-label={`Notifications${unread ? `, ${unread} unread` : ""}`}>
          <Bell className="h-[18px] w-[18px]" />
          {unread > 0 && (
            <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-accent-600 px-1 text-[10px] font-semibold text-white">
              {unread > 9 ? "9+" : unread}
            </span>
          )}
        </Link>}
      </div>
      {/* One copy only (the desktop sidebar is always mounted); phones use the header icon. */}
      {!inDrawer && <SearchLauncher sections={sections} variant="sidebar" />}
      <div className="flex-1 space-y-6 overflow-y-auto">
        {sections.map((s, i) => (
          <div key={i}>
            {s.title && <p className="mb-1 px-3 text-xs font-medium text-slate-400">{s.title}</p>}
            <ul className="space-y-0.5">
              {s.items.map((item) => {
                const active = item.href === activeHref;
                return (
                  <li key={item.href + item.label}>
                    <Link href={item.href} aria-current={active ? "page" : undefined}
                      className={cn("flex h-11 items-center rounded-lg px-3 text-sm",
                        active ? "bg-accent-50 font-semibold text-accent-600" : "text-slate-500 hover:bg-slate-50 hover:text-slate-900")}>
                      {item.label}
                      {item.count ? (
                        <span className="ml-auto rounded-full bg-accent-600 px-1.5 text-[11px] font-semibold leading-5 text-white tabular-nums" aria-label={`${item.count} new`}>
                          {item.count > 9 ? "9+" : item.count}
                        </span>
                      ) : null}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>
      <div className="mt-4 flex items-center gap-2.5 border-t border-slate-100 px-1 pt-4">
        <Link href="/profile" className="-m-1 flex min-w-0 flex-1 items-center gap-2.5 rounded-lg p-1 hover:bg-slate-50" title="My profile">
          <Avatar name={user.name} url={user.avatar} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium text-slate-900">{user.name}</p>
            <p className="truncate text-xs text-slate-500">{user.roleLabel}</p>
          </div>
        </Link>
        <form action="/auth/signout" method="post">
          <button className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label="Sign out" title="Sign out">
            <LogOut className="h-4 w-4" />
          </button>
        </form>
      </div>
    </nav>
  );

  return (
    <ToastProvider>
      <div className="min-h-screen bg-slate-50">
        <aside className="fixed inset-y-0 left-0 z-30 hidden w-52 border-r border-slate-200 bg-white lg:block">{nav(false)}</aside>

        <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-slate-200 bg-white px-4 lg:hidden">
          <button onClick={() => setOpen(true)} className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100" aria-label="Open menu">
            <Menu className="h-5 w-5" />
          </button>
          <span className="flex items-center gap-1.5 text-lg font-semibold tracking-tight text-slate-900"><LogoMark bold className="h-7" />Snazzl.</span>
          <span className="ml-auto"><SearchLauncher sections={sections} variant="icon" /></span>
          <Link href="/notifications" className="relative rounded-lg p-1.5 text-slate-500" aria-label="Notifications">
            <Bell className="h-5 w-5" />
            {unread > 0 && <span className="absolute right-1 top-1 h-2 w-2 rounded-full bg-accent-600" />}
          </Link>
        </header>

        {open && (
          <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true">
            <div className="absolute inset-0 bg-slate-900/20" onClick={() => setOpen(false)} />
            <aside className="absolute inset-y-0 left-0 w-64 bg-white shadow-xl">
              <button onClick={() => setOpen(false)} className="absolute right-3 top-6 z-10 rounded-lg p-1.5 text-slate-500" aria-label="Close menu">
                <X className="h-4 w-4" />
              </button>
              {nav(true)}
            </aside>
          </div>
        )}

        <main className="lg:pl-52">
          <div className="mx-auto max-w-6xl px-4 py-6 sm:px-7 lg:py-7">{children}</div>
        </main>
      </div>
    </ToastProvider>
  );
}
