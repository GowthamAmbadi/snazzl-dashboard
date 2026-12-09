import { cn } from "./cn";

// Soft, fully rounded status pills (the sample's style). Always used with words, never colour alone.
export type Tone = "slate" | "accent" | "green" | "amber" | "red" | "blue" | "orange" | "violet";
const tones: Record<Tone, string> = {
  slate: "bg-slate-100 text-slate-700",
  accent: "bg-accent-100 text-accent-700",
  green: "bg-emerald-50 text-emerald-700",
  amber: "bg-[#ffedE0] text-[#8f3d00]",
  red: "bg-red-50 text-red-700",
  blue: "bg-sky-50 text-sky-700",
  orange: "bg-[#ffedE0] text-[#8f3d00]",
  violet: "bg-violet-50 text-violet-700",
};

export function Badge({ tone = "slate", className, children }: { tone?: Tone; className?: string; children: React.ReactNode }) {
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs whitespace-nowrap", tones[tone], className)}>
      {children}
    </span>
  );
}
