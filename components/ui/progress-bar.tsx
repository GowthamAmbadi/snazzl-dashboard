import { cn } from "./cn";

export function ProgressBar({ value, className, showLabel }: { value: number; className?: string; showLabel?: boolean }) {
  const v = Math.max(0, Math.min(100, Math.round(value)));
  return (
    <div className={cn("flex items-center gap-2", className)}>
      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuenow={v} aria-valuemin={0} aria-valuemax={100}>
        <div className={cn("h-full rounded-full", v >= 100 ? "bg-emerald-500" : "bg-accent-600")} style={{ width: `${v}%` }} />
      </div>
      {showLabel && <span className="w-9 text-right text-xs tabular-nums text-slate-500">{v}%</span>}
    </div>
  );
}
