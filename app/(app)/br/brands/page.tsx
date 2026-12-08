import Link from "next/link";
import { Store } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Disclosure } from "@/components/ui/disclosure";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { StageBadge } from "@/components/br/badges";
import { BrandForm } from "@/components/br/forms";
import { BrTabs } from "@/components/br/tabs";
import { STAGES, type Brand } from "@/lib/br";
import { brContext } from "@/lib/br-data";
import { formatDate, todayIST } from "@/lib/format";
import { displayName } from "@/lib/viewer";

export const metadata = { title: "Brand acquisition" };

export default async function BrandsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const { v, isManager, supabase, lists, listMembers, people } = await brContext();
  let q = supabase.from("brands").select("*").order("next_follow_up", { ascending: true, nullsFirst: false }).order("name").limit(3000);
  if (sp.list) q = q.eq("list_id", sp.list);
  if (sp.stage) q = q.eq("stage", sp.stage);
  if (sp.q) q = q.ilike("name", `%${sp.q.replace(/[%_]/g, "")}%`);
  const today = todayIST();
  if (sp.due === "1") q = q.lte("next_follow_up", today);
  // Head's "filter by person": brands on the lists that person belongs to.
  let personLists: string[] | null = null;
  if (sp.person) {
    personLists = listMembers.filter((m) => m.user_id === sp.person).map((m) => m.list_id);
    q = q.in("list_id", personLists.length ? personLists : ["00000000-0000-0000-0000-000000000000"]);
  }
  const { data } = await q;
  const brands = (data ?? []) as Brand[];
  const listName = new Map(lists.map((l) => [l.id, l.name]));
  const myLists = isManager ? lists : lists.filter((l) => listMembers.some((m) => m.list_id === l.id && m.user_id === v.id));
  const brPeople = [...new Set(listMembers.map((m) => m.user_id))].map((id) => people.byId.get(id)).filter((p): p is NonNullable<typeof p> => !!p)
    .sort((a, b) => displayName(a).localeCompare(displayName(b)));
  const filtered = Boolean(sp.list || sp.stage || sp.q || sp.due || sp.person);

  return (
    <>
      <PageHeader title={isManager ? "Business Relations" : "My brands"}
        description={isManager ? "Every list. Filter by person to see someone's brands." : "Brands on your lists. Partners on a shared list see the same records and each other's updates."} />
      <BrTabs active="/br/brands" manager={isManager} />

      <form action="/br/brands" className="mb-4 flex flex-wrap gap-2">
        <input key={sp.q ?? ""} name="q" defaultValue={sp.q ?? ""} placeholder="Search brand" aria-label="Search brand" className="h-8 w-44 rounded-lg border border-slate-200 bg-white px-2.5 text-sm" />
        {isManager && (
          <select key={`p${sp.person ?? ""}`} name="person" defaultValue={sp.person ?? ""} aria-label="Person" className="h-8 rounded-lg border border-slate-200 bg-white px-2 text-sm">
            <option value="">Everyone</option>{brPeople.map((p) => <option key={p.id} value={p.id}>{displayName(p)}</option>)}
          </select>
        )}
        {myLists.length > 1 && (
          <select key={`l${sp.list ?? ""}`} name="list" defaultValue={sp.list ?? ""} aria-label="List" className="h-8 rounded-lg border border-slate-200 bg-white px-2 text-sm">
            <option value="">All lists</option>{myLists.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
        )}
        <select key={`s${sp.stage ?? ""}`} name="stage" defaultValue={sp.stage ?? ""} aria-label="Stage" className="h-8 rounded-lg border border-slate-200 bg-white px-2 text-sm">
          <option value="">Any stage</option>{STAGES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
        </select>
        <label className="inline-flex items-center gap-1.5 text-sm text-slate-600"><input type="checkbox" name="due" value="1" defaultChecked={sp.due === "1"} className="accent-[#3446C8]" />Follow-up due</label>
        <button className="h-8 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700 hover:bg-slate-50">Filter</button>
        {filtered && <Link href="/br/brands" className="self-center text-xs text-accent-700 hover:underline">Clear</Link>}
      </form>

      {myLists.length > 0 && (
        <Disclosure className="mb-4 rounded-xl border border-slate-200 bg-white" summaryClassName="cursor-pointer px-5 py-3 text-sm font-medium text-accent-700" summary="+ Add a brand">
          <div className="border-t border-slate-100 px-5 py-4"><BrandForm lists={myLists} /></div>
        </Disclosure>
      )}

      <Card className="overflow-hidden">
        {brands.length ? (
          <div className="scroll-thin overflow-x-auto">
            <table className="w-full min-w-[1280px] text-sm">
              <thead><tr className="border-b border-slate-100 text-left text-xs text-slate-500">
                <th className="px-4 py-2 font-medium">Brand</th><th className="px-3 py-2 font-medium">Stage</th><th className="px-3 py-2 font-medium">Remarks</th>
                <th className="px-3 py-2 font-medium">Lead</th><th className="px-3 py-2 font-medium">Phone</th><th className="px-3 py-2 font-medium">Lead status</th>
                <th className="px-3 py-2 font-medium">Last contacted</th><th className="px-3 py-2 font-medium">Next follow-up</th><th className="px-3 py-2 font-medium">Snazzl POC</th>
                <th className="px-3 py-2 font-medium">Location</th><th className="px-3 py-2 font-medium">Sheet</th>{isManager && <th className="px-4 py-2 font-medium">List</th>}
              </tr></thead>
              <tbody className="divide-y divide-slate-50">
                {brands.map((b) => (
                  <tr key={b.id} className="align-top hover:bg-slate-50">
                    <td className="px-4 py-2.5"><Link href={`/br/brands/${b.id}`} className="font-medium text-slate-900 hover:text-accent-700">{b.name}</Link></td>
                    <td className="px-3 py-2.5"><StageBadge stage={b.stage} /></td>
                    <td className="max-w-56 px-3 py-2.5 text-slate-600"><span className="line-clamp-2">{b.remarks}</span></td>
                    <td className="px-3 py-2.5 text-slate-700">{b.lead_name}{b.lead_role && <span className="block text-xs text-slate-500">{b.lead_role}</span>}</td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-slate-700">{b.phone && <a href={`tel:${b.phone.replace(/[^+\d]/g, "")}`} className="hover:text-accent-700">{b.phone}</a>}</td>
                    <td className="max-w-48 px-3 py-2.5 text-slate-600"><span className="line-clamp-2">{b.lead_status}</span></td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-slate-600">{formatDate(b.last_contacted)}</td>
                    <td className={`whitespace-nowrap px-3 py-2.5 ${b.next_follow_up && b.next_follow_up <= today ? "font-medium text-red-600" : "text-slate-600"}`}>{formatDate(b.next_follow_up)}</td>
                    <td className="px-3 py-2.5 text-slate-600">{b.poc}</td>
                    <td className="px-3 py-2.5 text-slate-600">{b.location}</td>
                    <td className="px-3 py-2.5 text-xs text-slate-500">{b.sheet}</td>
                    {isManager && <td className="px-4 py-2.5 text-xs text-slate-500">{listName.get(b.list_id)}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState icon={Store} title={filtered ? "No brands match" : "No brands yet"}
            description={filtered ? "Try clearing the filters." : myLists.length ? "Add one above, or ask your admin to run the Excel import." : "You're not on a brand list yet. Ask your head to add you."} />
        )}
      </Card>
      <p className="mt-2 text-xs text-slate-400">{brands.length} brand{brands.length === 1 ? "" : "s"}</p>
    </>
  );
}
