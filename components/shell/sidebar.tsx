"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import {
  Activity, Bell, Building2, CalendarDays, IdCard, PackageCheck, PiggyBank, Receipt, Store, Wallet, FolderKanban, Gauge, House, LayoutDashboard, LayoutGrid, ListChecks, LogOut, Menu, Rocket, Settings, Users, X,
} from "lucide-react";
import { Avatar } from "@/components/ui/avatar";
import { cn } from "@/components/ui/cn";
import type { NavIcon, NavSection } from "@/lib/nav";

const icons: Record<NavIcon, typeof House> = {
  home: House, tasks: ListChecks, projects: FolderKanban, departments: LayoutGrid, department: Building2,
  users: Users, settings: Settings, activity: Activity, bell: Bell, setup: Rocket,
  overview: LayoutDashboard, kpis: Gauge, meetings: CalendarDays,
  budget: PiggyBank, settlements: Wallet, people: IdCard, claims: Receipt, br: Store, catalogues: PackageCheck,
};

export function AppShell({
  sections, user, unread, children,
}: {
  sections: NavSection[];
  user: { name: string; email: string; avatar: string | null; roleLabel: string };
  unread: number;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  // The drawer closes itself on navigation: it is open only for the page it was opened on.
  const [openOn, setOpenOn] = useState<string | null>(null);
  const open = openOn === pathname;
  const setOpen = (v: boolean) => setOpenOn(v ? pathname : null);

  const nav = (
    <nav className="flex h-full flex-col">
      <div className="flex h-14 items-center justify-between px-4">
        <Link href="/" className="flex items-center gap-2">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-accent-600 text-sm font-bold text-white">S</span>
          <span className="text-[15px] font-semibold tracking-tight text-slate-900">Snazzl</span>
        </Link>
        <Link href="/notifications" className="relative rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900" aria-label={`Notifications${unread ? `, ${unread} unread` : ""}`}>
          <Bell className="h-[18px] w-[18px]" />
          {unread > 0 && (
            <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-accent-600 px-1 text-[10px] font-semibold text-white">
              {unread > 9 ? "9+" : unread}
            </span>
          )}
        </Link>
      </div>
      <div className="flex-1 space-y-5 overflow-y-auto px-3 py-3">
        {sections.map((s, i) => (
          <div key={i}>
            {s.title && <p className="mb-1 px-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">{s.title}</p>}
            <ul className="space-y-0.5">
              {s.items.map((item) => {
                const Icon = icons[item.icon];
                const active = pathname === item.href || pathname.startsWith(item.href + "/");
                return (
                  <li key={item.href}>
                    <Link href={item.href} aria-current={active ? "page" : undefined}
                      className={cn("flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm",
                        active ? "bg-accent-50 font-medium text-accent-700" : "text-slate-600 hover:bg-slate-50 hover:text-slate-900")}>
                      <Icon className="h-4 w-4 shrink-0" aria-hidden />
                      <span className="truncate">{item.label}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>
      <div className="border-t border-slate-100 p-3">
        <div className="flex items-center gap-2.5 px-1">
          <Avatar name={user.name} url={user.avatar} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium text-slate-900">{user.name}</p>
            <p className="truncate text-xs text-slate-500">{user.roleLabel}</p>
          </div>
          <form action="/auth/signout" method="post">
            <button className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label="Sign out" title="Sign out">
              <LogOut className="h-4 w-4" />
            </button>
          </form>
        </div>
      </div>
    </nav>
  );

  return (
    <div className="min-h-screen bg-slate-50/50">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 border-r border-slate-200 bg-white lg:block">{nav}</aside>

      <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-slate-200 bg-white px-4 lg:hidden">
        <button onClick={() => setOpen(true)} className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100" aria-label="Open menu">
          <Menu className="h-5 w-5" />
        </button>
        <span className="font-semibold text-slate-900">Snazzl</span>
        <Link href="/notifications" className="relative ml-auto rounded-lg p-1.5 text-slate-500" aria-label="Notifications">
          <Bell className="h-5 w-5" />
          {unread > 0 && <span className="absolute right-1 top-1 h-2 w-2 rounded-full bg-accent-600" />}
        </Link>
      </header>

      {open && (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true">
          <div className="absolute inset-0 bg-slate-900/30" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-64 bg-white shadow-xl">
            <button onClick={() => setOpen(false)} className="absolute right-2 top-14 rounded-lg p-1.5 text-slate-500" aria-label="Close menu">
              <X className="h-4 w-4" />
            </button>
            {nav}
          </aside>
        </div>
      )}

      <main className="lg:pl-60">
        <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 lg:px-8 lg:py-8">{children}</div>
      </main>
    </div>
  );
}
