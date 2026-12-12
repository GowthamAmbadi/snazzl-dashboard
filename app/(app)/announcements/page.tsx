import Link from "next/link";
import { FileText, Megaphone, Pin } from "lucide-react";
import { AcknowledgeButton, ManageButtons, Reactions } from "@/components/announcements/card-actions";
import { AnnouncementForm } from "@/components/announcements/post-form";
import { MarkSeen } from "@/components/announcements/mark-seen";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { SlideOver } from "@/components/ui/slide-over";
import { isImage, linkify, type Announcement } from "@/lib/announcements";
import { formatDate, formatDateTime, todayIST } from "@/lib/format";
import { getPeople } from "@/lib/queries";
import { createClient } from "@/lib/supabase/server";
import { displayName, requireViewer } from "@/lib/viewer";

export const metadata = { title: "Announcements" };

type Audience = { user_id: string; seen_at: string | null; acknowledged_at: string | null };

/** The company notice board: pinned first, then newest. Expired posts are hidden from readers. */
export default async function AnnouncementsPage({ searchParams }: { searchParams: Promise<{ expired?: string }> }) {
  const v = await requireViewer();
  const sp = await searchParams;
  const showExpired = sp.expired === "1";
  const today = todayIST();
  const supabase = await createClient();
  const [{ data: rows }, { data: deptRows }, { data: myReads }, { data: reactionRows }, people] = await Promise.all([
    supabase.from("announcements").select("*").order("pinned", { ascending: false }).order("created_at", { ascending: false }).limit(200),
    supabase.from("announcement_departments").select("announcement_id, department_id"),
    supabase.from("announcement_reads").select("announcement_id, acknowledged_at").eq("user_id", v.id),
    supabase.from("announcement_reactions").select("announcement_id, user_id, emoji"),
    getPeople(supabase),
  ]);
  const all = (rows ?? []) as Announcement[];
  const canManage = (a: Announcement) => v.isSuperAdmin || a.author_id === v.id;
  const expired = (a: Announcement) => !!a.expires_on && a.expires_on < today;
  const visible = all.filter((a) => (showExpired ? expired(a) && canManage(a) : !expired(a)));
  const expiredCount = all.filter((a) => expired(a) && canManage(a)).length;

  const deptName = new Map(v.departments.map((d) => [d.id, d.name]));
  const deptsOf = new Map<string, string[]>();
  for (const r of deptRows ?? []) deptsOf.set(r.announcement_id, [...(deptsOf.get(r.announcement_id) ?? []), deptName.get(r.department_id) ?? "Department"]);
  const audienceLabel = (a: Announcement) => (a.audience_all ? "Everyone" : (deptsOf.get(a.id) ?? []).join(", "));
  const acked = new Map((myReads ?? []).map((r) => [r.announcement_id as string, !!r.acknowledged_at]));
  const reactions = new Map<string, { counts: Record<string, number>; mine: string[] }>();
  for (const r of reactionRows ?? []) {
    const e = reactions.get(r.announcement_id) ?? { counts: {}, mine: [] };
    e.counts[r.emoji] = (e.counts[r.emoji] ?? 0) + 1;
    if (r.user_id === v.id) e.mine.push(r.emoji);
    reactions.set(r.announcement_id, e);
  }
  // Seen-by lists for the posts this person manages (most recent 30).
  const managed = visible.filter(canManage).slice(0, 30);
  const audiences = new Map<string, Audience[]>();
  await Promise.all(managed.map(async (a) => {
    const { data } = await supabase.rpc("announcement_audience", { aid: a.id });
    audiences.set(a.id, ((data ?? []) as Audience[]).filter((x) => x.user_id !== a.author_id));
  }));

  // Who may post, and to which departments.
  const postDepts = (v.isSuperAdmin ? v.departments : v.departments.filter((d) => v.headOf.includes(d.id))).map((d) => ({ id: d.id, name: d.name }));
  const canPost = v.isSuperAdmin || postDepts.length > 0;
  const name = (id: string | null) => (id ? displayName(people.byId.get(id)) : "Former member");

  return (
    <>
      <PageHeader title="Announcements"
        description="Company news and notices. Everyone an announcement is for gets a notification."
        actions={canPost ? (
          <SlideOver label="New announcement" size="lg" title="New announcement" description={v.isSuperAdmin ? "Post to everyone or chosen departments." : "Post to the departments you head."}>
            <AnnouncementForm departments={postDepts} canPostToAll={v.isSuperAdmin} today={today} />
          </SlideOver>
        ) : undefined} />
      <MarkSeen ids={visible.filter((a) => !acked.has(a.id)).map((a) => a.id)} />

      {(expiredCount > 0 || showExpired) && (
        <p className="mb-3 text-[13px]">
          {showExpired
            ? <Link href="/announcements" className="text-accent-700 hover:underline">← Back to current announcements</Link>
            : <Link href="/announcements?expired=1" className="text-slate-500 hover:text-accent-700">Expired announcements you posted or manage ({expiredCount})</Link>}
        </p>
      )}

      {visible.length ? (
        <div className="space-y-[18px]">
          {visible.map((a) => {
            const author = a.author_id ? people.byId.get(a.author_id) : undefined;
            const aud = audiences.get(a.id);
            const seen = aud?.filter((x) => x.seen_at).length ?? 0;
            const confirmed = aud?.filter((x) => x.acknowledged_at).length ?? 0;
            const missing = aud?.filter((x) => (a.requires_ack ? !x.acknowledged_at : !x.seen_at)) ?? [];
            const r = reactions.get(a.id) ?? { counts: {}, mine: [] };
            return (
              <Card key={a.id} id={`a-${a.id}`} className={`scroll-mt-20 ${a.pinned ? "border-accent-200" : ""}`}>
                <div className="px-5 pb-4 pt-5">
                  <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
                    <Avatar name={name(a.author_id)} url={author?.avatar_url} size="md" />
                    <div className="min-w-0 flex-1">
                      <h2 className="flex flex-wrap items-center gap-2 text-[16px] font-semibold text-slate-900">
                        {a.pinned && <Pin className="h-4 w-4 text-accent-600" aria-label="Pinned" />}
                        {a.title}
                      </h2>
                      <p className="mt-0.5 text-xs text-slate-500">
                        {name(a.author_id)} · {formatDateTime(a.created_at)}{a.edited_at ? " · edited" : ""}
                        {a.expires_on && ` · ${expired(a) ? "hidden since" : "until"} ${formatDate(a.expires_on)}`}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <Badge tone={a.audience_all ? "accent" : "slate"}>{audienceLabel(a)}</Badge>
                      {a.requires_ack && <Badge tone="amber">Confirmation needed</Badge>}
                    </div>
                  </div>

                  {a.body && (
                    <p className="mt-3 whitespace-pre-wrap break-words text-sm leading-6 text-slate-800">
                      {linkify(a.body).map((part, i) => part.href
                        ? <a key={i} href={part.href} target="_blank" rel="noopener noreferrer" className="text-accent-700 underline">{part.text}</a>
                        : <span key={i}>{part.text}</span>)}
                    </p>
                  )}

                  {a.attachment_path && (
                    isImage(a.attachment_type) ? (
                      <a href={`/api/announcements/${a.id}/file`} target="_blank" rel="noopener noreferrer" className="mt-3 block w-fit">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={`/api/announcements/${a.id}/file`} alt={a.attachment_name} loading="lazy" className="max-h-80 rounded-lg border border-slate-200 object-contain" />
                      </a>
                    ) : (
                      <a href={`/api/announcements/${a.id}/file`} target="_blank" rel="noopener noreferrer"
                        className="mt-3 inline-flex max-w-full items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-slate-800 hover:border-accent-300 hover:text-accent-700">
                        <FileText className="h-4 w-4 shrink-0" /><span className="truncate">{a.attachment_name || "Attachment"}</span>
                      </a>
                    )
                  )}

                  <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                    <Reactions id={a.id} counts={r.counts} mine={r.mine} />
                    {a.requires_ack && a.author_id !== v.id && <AcknowledgeButton id={a.id} done={acked.get(a.id) ?? false} />}
                  </div>
                </div>

                {canManage(a) && (
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-slate-100 px-5 py-2.5">
                    {aud && (
                      <details className="min-w-0 flex-1 text-[13px]">
                        <summary className="cursor-pointer text-slate-600">
                          {a.requires_ack ? `Confirmed by ${confirmed} of ${aud.length}` : `Seen by ${seen} of ${aud.length}`}
                          {missing.length > 0 && <span className="text-amber-700"> · {missing.length} not yet</span>}
                        </summary>
                        {missing.length > 0
                          ? <p className="mt-1.5 text-slate-600">{a.requires_ack ? "Not confirmed yet" : "Not seen yet"}: {missing.map((x) => name(x.user_id)).join(", ")}</p>
                          : <p className="mt-1.5 text-emerald-700">Everyone has {a.requires_ack ? "confirmed" : "seen"} it.</p>}
                      </details>
                    )}
                    <SlideOver label="Edit" variant="ghost" size="sm" triggerClassName="rounded-md px-2 py-1 text-[13px] font-medium text-accent-700 hover:bg-accent-50" title="Edit announcement">
                      <AnnouncementForm departments={postDepts} canPostToAll={v.isSuperAdmin} today={today} announcement={a} audienceLabel={audienceLabel(a)} />
                    </SlideOver>
                    <ManageButtons id={a.id} pinned={a.pinned} canRemind={missing.length > 0 && !expired(a)} />
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      ) : (
        <Card><EmptyState icon={Megaphone} title={showExpired ? "No expired announcements" : "No announcements yet"}
          description={canPost ? "Post one with the button above. Everyone it's for gets a notification." : "Company news and notices will appear here."} /></Card>
      )}
    </>
  );
}
