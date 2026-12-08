import Link from "next/link";
import { Card, CardHeader } from "@/components/ui/card";
import { StageBadge } from "@/components/br/badges";
import type { Brand } from "@/lib/br";
import { formatDate, todayIST, weekStart } from "@/lib/format";
import type { createClient } from "@/lib/supabase/server";

type Supa = Awaited<ReturnType<typeof createClient>>;

/** BR team member's day: their brands, follow-ups due, onboarded this week (no scores). */
export async function MyBrDay({ supabase, userId }: { supabase: Supa; userId: string }) {
  const today = todayIST();
  const [{ data: brands }, { data: events }] = await Promise.all([
    supabase.from("brands").select("id, name, stage, next_follow_up, lead_name").limit(3000),   // RLS: own lists only
    supabase.from("brand_events").select("kind").eq("user_id", userId).gte("occurred_on", weekStart(today)),
  ]);
  const list = (brands ?? []) as Pick<Brand, "id" | "name" | "stage" | "next_follow_up" | "lead_name">[];
  if (!list.length) return null;
  const due = list.filter((b) => b.next_follow_up && b.next_follow_up <= today).sort((a, b) => (a.next_follow_up ?? "").localeCompare(b.next_follow_up ?? ""));
  const count = (k: string) => (events ?? []).filter((e) => e.kind === k).length;
  return (
    <Card>
      <CardHeader title="My brands" action={<Link href="/br/brands" className="text-xs text-accent-700 hover:underline">All</Link>} />
      <div className="grid grid-cols-3 divide-x divide-slate-100 border-b border-slate-100 text-center">
        <div className="px-2 py-3"><p className="text-lg font-semibold tabular-nums text-slate-900">{list.length}</p><p className="text-xs text-slate-500">Brands</p></div>
        <div className="px-2 py-3"><p className={`text-lg font-semibold tabular-nums ${due.length ? "text-red-600" : "text-slate-900"}`}>{due.length}</p><p className="text-xs text-slate-500">Follow-ups due</p></div>
        <div className="px-2 py-3"><p className="text-lg font-semibold tabular-nums text-slate-900">{count("contacted")}</p><p className="text-xs text-slate-500">Contacted this week</p></div>
      </div>
      {due.length > 0 ? (
        <ul className="divide-y divide-slate-50">
          {due.slice(0, 6).map((b) => (
            <li key={b.id}>
              <Link href={`/br/brands/${b.id}`} className="flex items-center gap-2 px-5 py-2 text-sm hover:bg-slate-50">
                <span className="min-w-0 flex-1 truncate text-slate-800">{b.name}{b.lead_name && <span className="text-slate-500"> · {b.lead_name}</span>}</span>
                <StageBadge stage={b.stage} />
                <span className="w-14 text-right text-xs font-medium text-red-600">{b.next_follow_up === today ? "Today" : formatDate(b.next_follow_up, { short: true })}</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : <p className="px-5 py-3 text-sm text-slate-500">No follow-ups due. Nice.</p>}
    </Card>
  );
}
