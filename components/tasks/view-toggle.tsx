import Link from "next/link";
import { Columns3, List } from "lucide-react";
import { cn } from "@/components/ui/cn";

export function ViewToggle({ view, hrefFor }: { view: "list" | "board"; hrefFor: (v: "list" | "board") => string }) {
  const item = (v: "list" | "board", label: string, Icon: typeof List) => (
    <Link href={hrefFor(v)} aria-current={view === v ? "page" : undefined}
      className={cn("inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-sm",
        view === v ? "bg-white font-medium text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-800")}>
      <Icon className="h-4 w-4" />{label}
    </Link>
  );
  return (
    <div className="inline-flex rounded-lg bg-slate-100 p-0.5">
      {item("list", "List", List)}
      {item("board", "Board", Columns3)}
    </div>
  );
}
