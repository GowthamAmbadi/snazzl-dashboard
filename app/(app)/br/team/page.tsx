import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { Avatar } from "@/components/ui/avatar";
import { ListMemberControls, NewListForm } from "@/components/br/forms";
import { BrTabs } from "@/components/br/tabs";
import { brContext } from "@/lib/br-data";
import { formatINR, todayIST, weekStart } from "@/lib/format";
import { getMembers } from "@/lib/queries";
import { displayName } from "@/lib/viewer";

export const metadata = { title: "BR team" };

export default async function BrTeamPage() {
  const { dept, supabase, lists, listMembers, people } = await brContext({ managersOnly: true });
  const monday = weekStart(todayIST());
  const [members, { data: brands }, { data: events }, { data: history }, { data: claims }] = await Promise.all([
    getMembers(supabase, dept.id),
    supabase.from("brands").select("id, list_id"),
    supabase.from("brand_events").select("user_id, kind").gte("occurred_on", monday),
    supabase.from("brand_stage_history").select("changed_by").gte("changed_at", new Date(`${monday}T00:00:00+05:30`).toISOString()),
    supabase.from("expenses").select("submitted_by, amount, status").eq("department_id", dept.id).in("status", ["submitted", "approved"]),
  ]);
  const team = members.map((m) => people.byId.get(m.user_id)).filter((p): p is NonNullable<typeof p> => !!p && p.active)
    .sort((a, b) => displayName(a).localeCompare(displayName(b)));
  const listsOf = (uid: string) => listMembers.filter((m) => m.user_id === uid).map((m) => m.list_id);
  const opts = team.map((p) => ({ id: p.id, name: displayName(p) }));

  return (
    <>
      <PageHeader title="Business Relations" description="Each person's brands, this week's updates and pending claims. Manage who is on which list." />
      <BrTabs active="/br/team" manager />
      <Card className="mb-6 overflow-hidden">
        <CardHeader title="Team" description="Updates = contacts, follow-ups and stage changes since Monday" />
        <table className="w-full text-sm">
          <thead><tr className="border-b border-slate-100 text-left text-xs text-slate-500">
            <th className="px-5 py-2 font-medium">Person</th><th className="px-3 py-2 font-medium">Lists</th><th className="px-3 py-2 text-right font-medium">Brands</th>
            <th className="px-3 py-2 text-right font-medium">Updates this week</th><th className="px-5 py-2 text-right font-medium">Pending claims</th>
          </tr></thead>
          <tbody className="divide-y divide-slate-50">
            {team.map((p) => {
              const ls = listsOf(p.id);
              const brandCount = (brands ?? []).filter((b) => ls.includes(b.list_id)).length;
              const updates = (events ?? []).filter((e) => e.user_id === p.id).length + (history ?? []).filter((h) => h.changed_by === p.id).length;
              const pend = (claims ?? []).filter((c) => c.submitted_by === p.id);
              return (
                <tr key={p.id}>
                  <td className="px-5 py-2.5"><span className="flex items-center gap-2"><Avatar name={displayName(p)} url={p.avatar_url} size="xs" />{displayName(p)}</span></td>
                  <td className="px-3 py-2.5 text-slate-600">{ls.map((l) => lists.find((x) => x.id === l)?.name).join("; ") || <span className="text-slate-400">None</span>}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{brandCount}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{updates}</td>
                  <td className="px-5 py-2.5 text-right tabular-nums">{pend.length ? `${pend.length} · ${formatINR(pend.reduce((s, c) => s + Number(c.amount), 0))}` : "–"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Card>
      <Card>
        <CardHeader title="Brand lists" description="People on the same list share its brands (one record per brand)." />
        <CardBody className="space-y-4">
          {lists.map((l) => (
            <div key={l.id} className="flex flex-wrap items-center gap-3 border-b border-slate-50 pb-3">
              <span className="w-44 text-sm font-medium text-slate-800">{l.name}</span>
              <ListMemberControls listId={l.id}
                members={listMembers.filter((m) => m.list_id === l.id).map((m) => ({ id: m.user_id, name: displayName(people.byId.get(m.user_id)) }))}
                options={opts.filter((o) => !listMembers.some((m) => m.list_id === l.id && m.user_id === o.id))} />
            </div>
          ))}
          <NewListForm />
        </CardBody>
      </Card>
    </>
  );
}
