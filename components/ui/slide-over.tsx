"use client";
import { createContext, useContext, useEffect, useState } from "react";
import { X } from "lucide-react";
import { buttonClass } from "./button";

const SlideOverContext = createContext<(() => void) | null>(null);
/** Inside a slide-over: closes it (ActionForm calls this after a successful save). */
export const useCloseSlideOver = () => useContext(SlideOverContext);

/**
 * A panel that slides in from the right for creating or editing, so the page underneath stays
 * calm. Opened by its trigger button; closes on Esc, on the backdrop, or after a successful save.
 */
export function SlideOver({
  title, description, label, variant = "primary", size = "md", children, defaultOpen = false, triggerClassName,
}: {
  title: string;
  description?: string;
  label: React.ReactNode;
  variant?: "primary" | "secondary" | "ghost";
  size?: "sm" | "md" | "lg";
  children: React.ReactNode;
  defaultOpen?: boolean;
  triggerClassName?: string;
}) {
  const [open, setOpen] = useState(defaultOpen);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={triggerClassName ?? buttonClass(variant, size)}>{label}</button>
      {open && (
        <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label={title}>
          <div className="absolute inset-0 bg-slate-900/20" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 right-0 flex w-full max-w-lg flex-col bg-white shadow-2xl [animation:snz-slide-in_.18s_ease-out]">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-6 py-5">
              <div>
                <h2 className="text-lg font-semibold text-slate-900">{title}</h2>
                {description && <p className="mt-0.5 text-[13px] text-slate-500">{description}</p>}
              </div>
              <button type="button" onClick={() => setOpen(false)} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label="Close"><X className="h-5 w-5" /></button>
            </div>
            <div className="flex-1 overflow-y-auto px-6 py-5">
              <SlideOverContext.Provider value={() => setOpen(false)}>{children}</SlideOverContext.Provider>
            </div>
          </aside>
        </div>
      )}
    </>
  );
}
