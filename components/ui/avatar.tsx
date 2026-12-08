import { initials } from "@/lib/format";
import { cn } from "./cn";

export function Avatar({ name, url, size = "sm" }: { name: string; url?: string | null; size?: "xs" | "sm" | "md" }) {
  const dim = size === "xs" ? "h-5 w-5 text-[10px]" : size === "sm" ? "h-7 w-7 text-xs" : "h-9 w-9 text-sm";
  if (url) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={url} alt="" referrerPolicy="no-referrer" className={cn("shrink-0 rounded-full object-cover", dim)} />;
  }
  return (
    <span className={cn("inline-flex shrink-0 items-center justify-center rounded-full bg-accent-100 font-medium text-accent-700", dim)} aria-hidden>
      {initials(name)}
    </span>
  );
}
