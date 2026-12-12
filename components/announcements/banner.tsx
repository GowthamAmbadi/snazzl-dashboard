import Link from "next/link";
import { Megaphone } from "lucide-react";
import { GotItButton } from "@/components/announcements/card-actions";
import type { Announcement } from "@/lib/announcements";
import { todayIST } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";
import type { Viewer } from "@/lib/viewer";

/**
 * Up to three new announcements at the top of Overview and My day. "Got it" marks one as seen;
 * posts that ask for confirmation stay until "I've read this" on the board.
 */
export async function AnnouncementBanner({ v }: { v: Viewer }) {
  const supabase = await createClient();
  const today = todayIST();
  const { data } = await supabase.from("announcements")
    .select("id, title, requires_ack, author_id, expires_on, created_at")
    .or(`expires_on.is.null,expires_on.gte.${today}`).order("created_at", { ascending: false }).limit(30);
  const list = ((data ?? []) as Pick<Announcement, "id" | "title" | "requires_ack" | "author_id">[]).filter((a) => a.author_id !== v.id);
  if (!list.length) return null;
  const { data: reads } = await supabase.from("announcement_reads").select("announcement_id, acknowledged_at")
    .eq("user_id", v.id).in("announcement_id", list.map((a) => a.id));
  const read = new Map((reads ?? []).map((r) => [r.announcement_id as string, r.acknowledged_at as string | null]));
  const open = list.filter((a) => !read.has(a.id) || (a.requires_ack && !read.get(a.id))).slice(0, 3);
  if (!open.length) return null;
  return (
    <div className="mb-[18px] space-y-2">
      {open.map((a) => (
        <div key={a.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-accent-200 bg-accent-50 px-4 py-2.5">
          <Megaphone className="h-4 w-4 shrink-0 text-accent-700" aria-hidden />
          <p className="min-w-0 flex-1 text-sm text-accent-900">
            <span className="font-semibold">{a.title}</span>
            {a.requires_ack && <span className="ml-2 text-xs text-accent-700">Please confirm you&apos;ve read it</span>}
          </p>
          <Link href={`/announcements#a-${a.id}`} className="rounded-md px-2 py-1 text-[13px] font-medium text-accent-800 hover:bg-white/60">Read</Link>
          {!a.requires_ack && <GotItButton id={a.id} />}
        </div>
      ))}
    </div>
  );
}
