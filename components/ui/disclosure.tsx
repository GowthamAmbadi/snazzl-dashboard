"use client";
import { useState } from "react";

/**
 * A collapsible panel that remembers whether the user opened it. (A plain <details open={…}>
 * snaps shut when the page refreshes after saving, hiding the confirmation message.)
 */
export function Disclosure({
  summary, defaultOpen = false, className, summaryClassName, children,
}: { summary: React.ReactNode; defaultOpen?: boolean; className?: string; summaryClassName?: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <details className={className} open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className={summaryClassName ?? "cursor-pointer px-5 py-3 text-sm font-medium text-slate-700"}>{summary}</summary>
      {children}
    </details>
  );
}
