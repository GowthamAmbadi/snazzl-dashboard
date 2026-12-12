"use client";
import { useOptimistic, useState, useTransition } from "react";
import { Bell, Check, Pin, PinOff, Trash2 } from "lucide-react";
import { acknowledge, deleteAnnouncement, markSeen, pinAnnouncement, remindAnnouncement, toggleReaction } from "@/app/(app)/announcements/actions";
import { useToast } from "@/components/ui/toast";
import { cn } from "@/components/ui/cn";
import { REACTIONS } from "@/lib/announcements";

/** 👍 🎉 ❤️ with counts; tap to add or remove your own. */
export function Reactions({ id, counts, mine }: { id: string; counts: Record<string, number>; mine: string[] }) {
  const [state, setState] = useOptimistic({ counts, mine }, (s, e: { emoji: string; on: boolean }) => ({
    counts: { ...s.counts, [e.emoji]: Math.max(0, (s.counts[e.emoji] ?? 0) + (e.on ? 1 : -1)) },
    mine: e.on ? [...s.mine, e.emoji] : s.mine.filter((x) => x !== e.emoji),
  }));
  const [, start] = useTransition();
  const toast = useToast();
  return (
    <div className="flex flex-wrap gap-1.5">
      {REACTIONS.map((emoji) => {
        const on = state.mine.includes(emoji);
        const n = state.counts[emoji] ?? 0;
        return (
          <button key={emoji} type="button" aria-pressed={on} aria-label={`${emoji} ${n}`}
            onClick={() => start(async () => {
              setState({ emoji, on: !on });
              const r = await toggleReaction(id, emoji, !on);
              if (r.error) toast?.(r.error);
            })}
            className={cn("inline-flex h-8 items-center gap-1 rounded-full border px-2.5 text-sm transition-colors",
              on ? "border-accent-300 bg-accent-50 text-accent-800" : "border-slate-200 bg-white text-slate-600 hover:border-slate-300")}>
            <span>{emoji}</span>{n > 0 && <span className="text-xs tabular-nums">{n}</span>}
          </button>
        );
      })}
    </div>
  );
}

/** "I've read this" for posts that ask for confirmation. */
export function AcknowledgeButton({ id, done }: { id: string; done: boolean }) {
  const [pending, start] = useTransition();
  const [ok, setOk] = useState(done);
  const toast = useToast();
  if (ok) return <span className="inline-flex items-center gap-1 text-[13px] font-medium text-emerald-700"><Check className="h-4 w-4" />You confirmed you&apos;ve read this</span>;
  return (
    <button type="button" disabled={pending}
      onClick={() => start(async () => { const r = await acknowledge(id); if (r.error) toast?.(r.error); else setOk(true); })}
      className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-accent-600 px-3.5 text-sm font-medium text-white hover:bg-accent-700 disabled:opacity-60">
      <Check className="h-4 w-4" />{pending ? "Saving…" : "I've read this"}
    </button>
  );
}

/** For the author and Super Admins: pin, remind, delete. */
export function ManageButtons({ id, pinned, canRemind }: { id: string; pinned: boolean; canRemind: boolean }) {
  const [pending, start] = useTransition();
  const toast = useToast();
  const btn = "inline-flex items-center gap-1 rounded-md px-2 py-1 text-[13px] font-medium disabled:opacity-50";
  return (
    <div className="flex flex-wrap items-center gap-1">
      <button type="button" disabled={pending} className={cn(btn, "text-slate-600 hover:bg-slate-100")}
        onClick={() => start(async () => { const r = await pinAnnouncement(id, !pinned); toast?.(r.error ?? (pinned ? "Unpinned." : "Pinned to the top.")); })}>
        {pinned ? <PinOff className="h-3.5 w-3.5" /> : <Pin className="h-3.5 w-3.5" />}{pinned ? "Unpin" : "Pin"}
      </button>
      {canRemind && (
        <button type="button" disabled={pending} className={cn(btn, "text-slate-600 hover:bg-slate-100")}
          onClick={() => start(async () => {
            const r = await remindAnnouncement(id);
            toast?.(r.error ?? (r.count ? `Reminder sent to ${r.count} ${r.count === 1 ? "person" : "people"}.` : "Everyone has already seen it."));
          })}>
          <Bell className="h-3.5 w-3.5" />Remind
        </button>
      )}
      <button type="button" disabled={pending} className={cn(btn, "text-slate-500 hover:bg-red-50 hover:text-red-600")}
        onClick={() => {
          if (!confirm("Delete this announcement for everyone? This can't be undone.")) return;
          start(async () => { const r = await deleteAnnouncement(id); toast?.(r.error ?? "Announcement deleted."); });
        }}>
        <Trash2 className="h-3.5 w-3.5" />Delete
      </button>
    </div>
  );
}

/** "Got it" on the banner: marks the announcement as seen. */
export function GotItButton({ id }: { id: string }) {
  const [pending, start] = useTransition();
  return (
    <button type="button" disabled={pending} onClick={() => start(() => markSeen([id]))}
      className="rounded-md px-2 py-1 text-[13px] font-medium text-accent-800 hover:bg-white/60 disabled:opacity-50">
      {pending ? "…" : "Got it"}
    </button>
  );
}
