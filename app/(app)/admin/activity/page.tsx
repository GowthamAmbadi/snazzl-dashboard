import Link from "next/link";
import { Activity } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { PillTabs } from "@/components/ui/pill-tabs";
import { AREAS, areaOf, changes, fieldLabel, formatField, sentence, type AuditRow, type Names } from "@/lib/activity";
import { formatDateTime } from "@/lib/format";
import { getPeople } from "@/lib/queries";
import { createClient } from "@/lib/supabase/server";
import { displayName, requireSuperAdmin } from "@/lib/viewer";

export const metadata = { title: "Activity log" };

const PAGE = 100;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export default async function ActivityPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const v = await requireSuperAdmin();
  const sp = await searchParams;
  const area = AREAS.find((a) => a.key === sp.area);
  const who = sp.who && UUID.test(sp.who) ? sp.who : undefined;
  const from = sp.from && DAY.test(sp.from) ? sp.from : undefined;
  const to = sp.to && DAY.test(sp.to) ? sp.to : undefined;
  const before = sp.before && /^\d+$/.test(sp.before) ? Number(sp.before) : undefined;

  const supabase = await createClient();
  let q = supabase.from("audit_log").select("*").order("id", { ascending: false }).limit(PAGE + 1);
  if (area) q = q.in("table_name", [...area.tables]);
  if (who) q = q.eq("actor_id", who);
  if (from) q = q.gte("created_at", `${from}T00:00:00+05:30`);
  if (to) q = q.lte("created_at", `${to}T23:59:59.999+05:30`);
  if (before) q = q.lt("id", before);
  const [{ data }, people] = await Promise.all([q, getPeople(supabase)]);
  const all = (data ?? []) as AuditRow[];
  const rows = all.slice(0, PAGE);
  const more = all.length > PAGE;

  // Names for the things the entries point to (tasks, brands, projects…), looked up in one go.
  const idsIn = (tables: string[], keys: string[]) => [...new Set(rows.filter((r) => tables.includes(r.table_name))
    .flatMap((r) => keys.map((k) => (r.after ?? r.before ?? {})[k])).filter((x): x is string => typeof x === "string" && UUID.test(x)))];
  const taskIds = idsIn(["task_notes"], ["task_id"]);
  const meetingIds = idsIn(["meeting_invitees"], ["meeting_id"]);
  const [projects, kpis, metrics, lists, cats, brands, creds, tasks, meetings] = await Promise.all([
    supabase.from("projects").select("id, name"),
    supabase.from("kpis").select("id, name"),
    supabase.from("target_metrics").select("id, label"),
    supabase.from("brand_lists").select("id, name"),
    supabase.from("expense_categories").select("id, name"),
    supabase.from("brands").select("id, name"),
    supabase.from("partner_credentials").select("id, brand_id"),
    taskIds.length ? supabase.from("tasks").select("id, title").in("id", taskIds) : Promise.resolve({ data: [] }),
    meetingIds.length ? supabase.from("meetings").select("id, title").in("id", meetingIds) : Promise.resolve({ data: [] }),
  ]);
  const other = new Map<string, string>();
  for (const d of v.departments) other.set(d.id, d.name);
  for (const r of (projects.data ?? []) as { id: string; name: string }[]) other.set(r.id, r.name);
  for (const r of (kpis.data ?? []) as { id: string; name: string }[]) other.set(r.id, r.name);
  for (const r of (metrics.data ?? []) as { id: string; label: string }[]) other.set(r.id, r.label);
  for (const r of (lists.data ?? []) as { id: string; name: string }[]) other.set(r.id, r.name);
  for (const r of (cats.data ?? []) as { id: string; name: string }[]) other.set(r.id, r.name);
  for (const r of (brands.data ?? []) as { id: string; name: string }[]) other.set(r.id, r.name);
  for (const r of (tasks.data ?? []) as { id: string; title: string }[]) other.set(r.id, r.title);
  for (const r of (meetings.data ?? []) as { id: string; title: string }[]) other.set(r.id, r.title);
  for (const r of (creds.data ?? []) as { id: string; brand_id: string }[]) { const n = other.get(r.brand_id); if (n) other.set(r.id, n); }
  const names: Names = {
    person: (id) => { const p = people.byId.get(id); return p ? displayName(p) : undefined; },
    other: (id) => other.get(id),
  };

  const href = (patch: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    for (const [k, val] of Object.entries({ area: area?.key, who, from, to, ...patch })) if (val) p.set(k, val);
    const s = p.toString();
    return `/admin/activity${s ? `?${s}` : ""}`;
  };
  const active = people.list.filter((p) => p.active).sort((a, b) => displayName(a).localeCompare(displayName(b)));

  return (
    <>
      <PageHeader title="Activity log" description="Every change in Snazzl.: who made it, when, and what changed. Only Super Admins see this. Entries can't be edited or deleted. Passwords and Google tokens are never shown." />

      <PillTabs className="mb-3" active={href({ before: undefined })}
        tabs={[{ href: href({ area: undefined, before: undefined }), label: "Everything" }, ...AREAS.map((a) => ({ href: href({ area: a.key, before: undefined }), label: a.label }))]} />

      <form action="/admin/activity" className="mb-5 flex flex-wrap items-end gap-2">
        {area && <input type="hidden" name="area" value={area.key} />}
        <label className="text-[13px] text-slate-600">Who
          <select key={`who-${who ?? ""}`} name="who" defaultValue={who ?? ""} className="mt-1 block h-9 rounded-lg border border-slate-200 bg-white px-2 text-sm">
            <option value="">Anyone</option>
            {active.map((p) => <option key={p.id} value={p.id}>{displayName(p)}</option>)}
          </select>
        </label>
        <label className="text-[13px] text-slate-600">From
          <input key={`from-${from ?? ""}`} type="date" name="from" defaultValue={from} className="mt-1 block h-9 rounded-lg border border-slate-200 bg-white px-2 text-sm" />
        </label>
        <label className="text-[13px] text-slate-600">To
          <input key={`to-${to ?? ""}`} type="date" name="to" defaultValue={to} className="mt-1 block h-9 rounded-lg border border-slate-200 bg-white px-2 text-sm" />
        </label>
        <button className={buttonClass("secondary", "md", "h-9")}>Filter</button>
        {(who || from || to) && <Link href={href({ who: undefined, from: undefined, to: undefined, before: undefined })} className="h-9 px-2 text-[13px] leading-9 text-accent-700 hover:underline">Clear</Link>}
      </form>

      <Card>
        {rows.length ? (
          <ul className="divide-y divide-slate-100">
            {rows.map((r) => {
              const diff = changes(r);
              return (
                <li key={r.id} className="px-5 py-3">
                  <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                    <span className="w-36 shrink-0 text-xs tabular-nums text-slate-400">{formatDateTime(r.created_at)}</span>
                    <span className="min-w-0 flex-1 text-sm text-slate-800">{sentence(r, names)}</span>
                    <Badge tone={r.action === "delete" ? "red" : r.action === "insert" ? "green" : undefined}>{areaOf(r.table_name)?.label ?? r.table_name}</Badge>
                  </div>
                  {diff.length > 0 && (
                    <details className="group ml-0 mt-1.5 sm:ml-39">
                      <summary className="cursor-pointer select-none text-xs text-accent-700 hover:underline">
                        {r.action === "update" ? `${diff.length} change${diff.length === 1 ? "" : "s"}` : "Details"}
                      </summary>
                      <table className="mt-2 w-full max-w-2xl text-xs">
                        <tbody>
                          {diff.map((c) => (
                            <tr key={c.field} className="align-top">
                              <td className="w-40 py-0.5 pr-3 text-slate-500">{fieldLabel(c.field)}</td>
                              <td className="py-0.5 text-slate-800">
                                {r.action === "update"
                                  ? (c.field === "avatar_url" ? (c.to ? "New photo" : "Photo removed")
                                    : <><span className="text-slate-400 line-through decoration-slate-300">{formatField(c.field, c.from, names)}</span> → {formatField(c.field, c.to, names)}</>)
                                  : formatField(c.field, r.action === "insert" ? c.to : c.from, names)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </details>
                  )}
                </li>
              );
            })}
          </ul>
        ) : <EmptyState icon={Activity} title="Nothing here" description={area || who || from || to ? "No changes match these filters." : "No activity yet."} />}
      </Card>

      {(more || before) && (
        <div className="mt-4 flex justify-between">
          {before ? <Link href={href({ before: undefined })} className={buttonClass("ghost", "md")}>← Newest</Link> : <span />}
          {more && <Link href={href({ before: String(rows.at(-1)!.id) })} className={buttonClass("secondary", "md")}>Older entries →</Link>}
        </div>
      )}
    </>
  );
}
