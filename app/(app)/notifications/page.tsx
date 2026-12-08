import Link from "next/link";
import { Bell } from "lucide-react";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { formatDateTime, timeAgo } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";
import type { Notification } from "@/lib/types";
import { requireViewer } from "@/lib/viewer";
import { markAllRead } from "./actions";

export const metadata = { title: "Notifications" };

export default async function NotificationsPage() {
  await requireViewer();
  const supabase = await createClient();
  const { data } = await supabase.from("notifications").select("*").order("created_at", { ascending: false }).limit(100);
  const list = (data ?? []) as Notification[];
  const unread = list.filter((n) => !n.read_at).length;

  return (
    <>
      <PageHeader title="Notifications" description="Assignments, blocked and overdue tasks."
        actions={unread > 0 ? (
          <form action={async () => { "use server"; await markAllRead(); }}>
            <button className="h-8 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700 hover:bg-slate-50">Mark all read</button>
          </form>
        ) : undefined} />
      <Card>
        {list.length ? (
          <ul className="divide-y divide-slate-100">
            {list.map((n) => (
              <li key={n.id}>
                <Link href={n.link ?? "#"} className="flex items-start gap-3 px-5 py-3 hover:bg-slate-50">
                  <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${n.read_at ? "bg-transparent" : "bg-accent-600"}`} aria-hidden />
                  <div className="min-w-0 flex-1">
                    <p className={`text-sm ${n.read_at ? "text-slate-600" : "font-medium text-slate-900"}`}>{n.title}</p>
                    {n.body && <p className="text-sm text-slate-500">{n.body}</p>}
                  </div>
                  <span className="shrink-0 text-xs text-slate-400" title={formatDateTime(n.created_at)}>{timeAgo(n.created_at)}</span>
                </Link>
              </li>
            ))}
          </ul>
        ) : <EmptyState icon={Bell} title="No notifications" description="You'll hear about new assignments, blocked tasks and overdue work here." />}
      </Card>
    </>
  );
}
