"use client";
import { useState } from "react";
import { cn } from "./cn";

const words = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

/** "02/12/2026" (day first) -> "2026-12-02"; anything unclear -> null. */
export function parseDayFirst(text: string): string | null {
  const m = text.trim().match(/^(\d{1,2})[/.\- ](\d{1,2})[/.\- ](\d{2}|\d{4})$/);
  if (!m) return null;
  const d = Number(m[1]), mo = Number(m[2]);
  const y = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
  const date = new Date(Date.UTC(y, mo - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d) return null;
  return date.toISOString().slice(0, 10);
}

export const toDayFirst = (iso: string) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : "");
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);

/**
 * A date typed day first (DD/MM/YYYY), the way dates are written in India, whatever language
 * the browser is set to. Shows the date in words underneath so a slip ("12 February" instead
 * of "2 December") is visible before saving, and warns about dates far in the past.
 * With `name`, the ISO date (YYYY-MM-DD) is posted in a hidden input.
 */
export function DateField({
  value, onChange, name, id, today, required, className, label = "Date",
}: { value: string; onChange?: (iso: string) => void; name?: string; id?: string; today?: string; required?: boolean; className?: string; label?: string }) {
  const [text, setText] = useState(toDayFirst(value));
  const [iso, setIso] = useState(value);
  const parsed = text ? parseDayFirst(text) : null;
  const old = parsed && today ? daysBetween(parsed, today) : 0;
  return (
    <div className={className}>
      <input id={id} value={text} inputMode="numeric" placeholder="DD/MM/YYYY" aria-label={label} required={required} autoComplete="off"
        onChange={(e) => {
          setText(e.target.value);
          const p = parseDayFirst(e.target.value);
          setIso(p ?? "");
          onChange?.(p ?? "");
        }}
        className={cn("h-9 w-full rounded-lg border bg-white px-2.5 text-sm tabular-nums text-slate-900 outline-none focus:border-accent-500 focus:ring-2 focus:ring-accent-100",
          text && !parsed ? "border-red-300" : "border-slate-200")} />
      {name && <input type="hidden" name={name} value={iso} />}
      <p className={cn("mt-0.5 text-[11px] leading-4", !text ? "text-slate-400" : !parsed ? "text-red-600" : old > 60 ? "text-amber-700" : "text-slate-500")}>
        {!text ? "Day / month / year" : !parsed ? "Use DD/MM/YYYY" : `${words.format(new Date(parsed + "T00:00:00Z"))}${old > 60 ? ` · ${Math.round(old / 30)} months ago` : old < 0 ? " · in the future" : ""}`}
      </p>
    </div>
  );
}
