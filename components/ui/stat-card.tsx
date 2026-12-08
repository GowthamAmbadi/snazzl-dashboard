import Link from "next/link";
import { cn } from "./cn";

export function StatCard({
  label, value, hint, tone = "default", href,
}: { label: string; value: React.ReactNode; hint?: React.ReactNode; tone?: "default" | "danger" | "success"; href?: string }) {
  const body = (
    <>
      <p className="text-xs font-medium text-slate-500">{label}</p>
      <p className={cn("mt-1 text-2xl font-semibold tabular-nums tracking-tight",
        tone === "danger" ? "text-red-600" : tone === "success" ? "text-emerald-600" : "text-slate-900")}>{value}</p>
      {hint && <p className="mt-0.5 text-xs text-slate-500">{hint}</p>}
    </>
  );
  const cls = "block rounded-xl border border-slate-200 bg-white px-4 py-3.5";
  return href ? <Link href={href} className={cn(cls, "hover:border-accent-200")}>{body}</Link> : <div className={cls}>{body}</div>;
}
