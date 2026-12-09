import Link from "next/link";
import { cn } from "./cn";

/** Stat card: 13px label, 30px number, 12px context line (e.g. "of ₹54L · 83%"). */
export function StatCard({
  label, value, hint, tone = "default", href,
}: { label: string; value: React.ReactNode; hint?: React.ReactNode; tone?: "default" | "danger" | "success"; href?: string }) {
  const body = (
    <>
      <p className="text-[13px] text-slate-500">{label}</p>
      <p className={cn("mb-1 mt-1.5 text-[30px] font-semibold leading-9 tracking-tight tabular-nums",
        tone === "danger" ? "text-red-600" : tone === "success" ? "text-emerald-700" : "text-slate-900")}>{value}</p>
      {hint && <p className="text-xs text-slate-500">{hint}</p>}
    </>
  );
  const cls = "block rounded-xl border border-slate-200 bg-white p-5";
  return href ? <Link href={href} className={cn(cls, "transition-colors hover:border-accent-200")}>{body}</Link> : <div className={cls}>{body}</div>;
}
