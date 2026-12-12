"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { CornerDownLeft, Loader2, Search } from "lucide-react";
import { cn } from "@/components/ui/cn";
import type { NavSection } from "@/lib/nav";
import type { SearchHit } from "@/app/api/search/route";

// Pages everyone has, besides the sidebar's own links.
const EXTRA_PAGES = [
  { href: "/profile", label: "My profile" },
  { href: "/notifications", label: "Notifications" },
  { href: "/leave", label: "Leave & WFH" },
];

/** Opens search with Ctrl+K / ⌘K, or "/" when not typing in a field. */
function useShortcut(open: () => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && (e.target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(e.target.tagName));
      if ((e.key === "k" || e.key === "K") && (e.ctrlKey || e.metaKey)) { e.preventDefault(); open(); }
      else if (e.key === "/" && !typing) { e.preventDefault(); open(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);
}

/**
 * Search everything: pages, people, brands, tasks, projects, KPIs, meetings, announcements and
 * partner records. Results come from /api/search, which only returns what the person can see.
 */
export function SearchLauncher({ sections, variant }: { sections: NavSection[]; variant: "sidebar" | "icon" }) {
  const [isOpen, setIsOpen] = useState(false);
  const open = useCallback(() => setIsOpen(true), []);
  // Only the sidebar copy listens for the shortcut (the header copy is for phones).
  return (
    <>
      {variant === "sidebar" ? <ShortcutListener open={open} /> : null}
      {variant === "sidebar" ? (
        <button type="button" onClick={open}
          className="mb-4 flex h-9 w-full items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-[13px] text-slate-500 hover:border-slate-300 hover:text-slate-700">
          <Search className="h-4 w-4" /><span className="flex-1 text-left">Search</span>
          <kbd className="rounded border border-slate-200 bg-white px-1 font-sans text-[10px] text-slate-400">Ctrl K</kbd>
        </button>
      ) : (
        <button type="button" onClick={open} className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100" aria-label="Search">
          <Search className="h-5 w-5" />
        </button>
      )}
      {isOpen && <SearchDialog sections={sections} onClose={() => setIsOpen(false)} />}
    </>
  );
}

function ShortcutListener({ open }: { open: () => void }) {
  useShortcut(open);
  return null;
}

function SearchDialog({ sections, onClose }: { sections: NavSection[]; onClose: () => void }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const [q, setQ] = useState("");
  // The latest answer from the server, with the words it answers.
  const [result, setResult] = useState<{ q: string; hits: SearchHit[] }>({ q: "", hits: [] });
  const [active, setActive] = useState(0);
  const term = q.trim();
  const searching = term.length >= 2;
  const hits = useMemo(() => (searching ? result.hits : []), [searching, result.hits]);
  const loading = searching && result.q !== term;

  useEffect(() => { input.current?.focus(); }, []);

  // Pages matching the words typed (from the person's own sidebar, so only pages they have).
  const pages = useMemo(() => {
    const all = [...sections.flatMap((s) => s.items.map((i) => ({ href: i.href, label: i.label }))), ...EXTRA_PAGES];
    const seen = new Set<string>();
    const unique = all.filter((p) => (seen.has(p.href) ? false : (seen.add(p.href), true)));
    const t = q.trim().toLowerCase();
    if (!t) return unique.slice(0, 8);
    return unique.filter((p) => p.label.toLowerCase().includes(t)).slice(0, 5);
  }, [sections, q]);

  // Ask the server, a moment after typing stops; older answers are ignored.
  useEffect(() => {
    if (term.length < 2) return;
    const ctrl = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(term)}`, { signal: ctrl.signal });
        const json = (await res.json()) as { hits: SearchHit[] };
        setResult({ q: term, hits: json.hits ?? [] });
      } catch {
        // Aborted (newer typing) or offline: stop the spinner, keep showing the last results.
        if (!ctrl.signal.aborted) setResult((r) => ({ q: term, hits: r.hits }));
      }
    }, 180);
    return () => { clearTimeout(timer); ctrl.abort(); };
  }, [term]);

  const items = useMemo(() => [
    ...pages.map((p) => ({ key: `page:${p.href}`, group: "Pages", title: p.label, subtitle: "", href: p.href })),
    ...hits.map((h) => ({ key: `${h.type}:${h.id}`, group: h.type, title: h.title, subtitle: h.subtitle, href: h.href })),
  ], [pages, hits]);
  const current = Math.min(active, Math.max(0, items.length - 1));

  const go = (href: string) => { onClose(); router.push(href); };

  useEffect(() => {
    list.current?.querySelector(`[data-index="${current}"]`)?.scrollIntoView({ block: "nearest" });
  }, [current]);

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === "Escape") { e.preventDefault(); onClose(); }
    else if (e.key === "ArrowDown") { e.preventDefault(); setActive((i) => Math.min(i + 1, items.length - 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive((i) => Math.max(i - 1, 0)); }
    else if (e.key === "Enter" && items[current]) { e.preventDefault(); go(items[current].href); }
  }

  let lastGroup = "";
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center p-3 pt-[10vh]" role="dialog" aria-modal="true" aria-label="Search">
      <div className="absolute inset-0 bg-slate-900/25" onClick={onClose} />
      <div className="relative flex max-h-[75vh] w-full max-w-xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl" onKeyDown={onKeyDown}>
        <div className="flex items-center gap-2 border-b border-slate-100 px-4">
          <Search className="h-4 w-4 shrink-0 text-slate-400" />
          <input ref={input} value={q} onChange={(e) => { setQ(e.target.value); setActive(0); }}
            placeholder="Search people, brands, tasks, pages…" aria-label="Search" autoComplete="off" spellCheck={false}
            className="h-12 flex-1 bg-transparent text-[15px] text-slate-900 outline-none placeholder:text-slate-400"
            role="combobox" aria-expanded="true" aria-controls="search-results" aria-activedescendant={items[current] ? `search-item-${current}` : undefined} />
          {loading && <Loader2 className="h-4 w-4 animate-spin text-slate-400" aria-label="Searching" />}
          <kbd className="hidden rounded border border-slate-200 px-1.5 text-[10px] text-slate-400 sm:block">Esc</kbd>
        </div>
        <ul ref={list} id="search-results" role="listbox" className="flex-1 overflow-y-auto py-2">
          {items.map((it, i) => {
            const header = it.group !== lastGroup ? it.group : null;
            lastGroup = it.group;
            return (
              <li key={it.key} role="presentation">
                {header && <p className="px-4 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-slate-400">{header}</p>}
                <button type="button" id={`search-item-${i}`} role="option" aria-selected={i === current} data-index={i}
                  onMouseMove={() => setActive(i)} onClick={() => go(it.href)}
                  className={cn("flex w-full items-center gap-3 px-4 py-2 text-left", i === current ? "bg-accent-50" : "")}>
                  <span className="min-w-0 flex-1">
                    <span className={cn("block truncate text-sm", i === current ? "font-medium text-accent-800" : "text-slate-900")}>{it.title}</span>
                    {it.subtitle && <span className="block truncate text-xs text-slate-500">{it.subtitle}</span>}
                  </span>
                  {i === current && <CornerDownLeft className="h-3.5 w-3.5 shrink-0 text-accent-600" aria-hidden />}
                </button>
              </li>
            );
          })}
          {searching && !loading && hits.length === 0 && (
            <li className="px-4 py-6 text-center text-sm text-slate-500">Nothing found for “{term}”.</li>
          )}
          {!searching && (
            <li className="px-4 pb-2 pt-3 text-xs text-slate-400">Type at least 2 letters to search people, brands, tasks, projects, KPIs, meetings and announcements.</li>
          )}
        </ul>
        <div className="hidden items-center gap-3 border-t border-slate-100 px-4 py-2 text-[11px] text-slate-400 sm:flex">
          <span>↑ ↓ to move</span><span>Enter to open</span><span>Esc to close</span>
        </div>
      </div>
    </div>
  );
}
