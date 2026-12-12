"use client";
import { useState } from "react";
import { postAnnouncement, updateAnnouncement } from "@/app/(app)/announcements/actions";
import { ActionForm, SubmitButton } from "@/components/ui/action-form";
import { DateField } from "@/components/ui/date-field";
import { Checkbox, Field, Input, Textarea } from "@/components/ui/field";
import { cn } from "@/components/ui/cn";
import { ATTACHMENT_ACCEPT, type Announcement } from "@/lib/announcements";

/**
 * Post (or edit) an announcement. Super Admins can post to everyone or any departments; heads
 * see only the departments they head. The audience can't change after posting.
 */
export function AnnouncementForm({
  departments, canPostToAll, today, announcement, audienceLabel,
}: {
  departments: { id: string; name: string }[];
  canPostToAll: boolean;
  today: string;
  announcement?: Announcement;
  audienceLabel?: string;
}) {
  const editing = !!announcement;
  const [audience, setAudience] = useState<"all" | "departments">(canPostToAll ? "all" : "departments");
  const [expires, setExpires] = useState(announcement?.expires_on ?? "");
  const k = announcement?.id ?? "new";
  return (
    <ActionForm action={editing ? updateAnnouncement : postAnnouncement} resetOnSuccess={!editing} className="space-y-4"
      onSuccess={editing ? undefined : () => { setExpires(""); setAudience(canPostToAll ? "all" : "departments"); }}>
      {editing && <input type="hidden" name="id" value={announcement.id} />}
      <input type="hidden" name="expires_on" value={expires} />
      <Field label="Title" htmlFor={`an-title-${k}`}>
        <Input id={`an-title-${k}`} name="title" required maxLength={150} defaultValue={announcement?.title} placeholder="e.g. Office closed on Friday" />
      </Field>
      <Field label="Message" htmlFor={`an-body-${k}`}>
        <Textarea id={`an-body-${k}`} name="body" rows={6} maxLength={5000} defaultValue={announcement?.body} placeholder="Write the details. Links are clickable." />
      </Field>

      {editing ? (
        <p className="rounded-lg bg-slate-50 px-3 py-2 text-[13px] text-slate-600">For: {audienceLabel}. The audience can&apos;t be changed after posting.</p>
      ) : (
        <div>
          <p className="mb-1.5 text-[13px] font-medium text-slate-600">Who is it for?</p>
          {canPostToAll && (
            <div className="mb-2 grid grid-cols-2 gap-2" role="radiogroup" aria-label="Audience">
              {([["all", "Everyone"], ["departments", "Chosen departments"]] as const).map(([v, label]) => (
                <button key={v} type="button" role="radio" aria-checked={audience === v} onClick={() => setAudience(v)}
                  className={cn("h-10 rounded-lg border text-sm font-medium transition-colors",
                    audience === v ? "border-accent-600 bg-accent-50 text-accent-700" : "border-slate-200 bg-white text-slate-700 hover:border-slate-300")}>
                  {label}
                </button>
              ))}
            </div>
          )}
          <input type="hidden" name="audience" value={audience} />
          {audience === "departments" && (
            <div className="grid gap-2 rounded-lg border border-slate-200 p-3 sm:grid-cols-2">
              {departments.map((d) => <Checkbox key={d.id} name="department" value={d.id} label={d.name} defaultChecked={departments.length === 1} />)}
            </div>
          )}
        </div>
      )}

      <div className="flex flex-wrap gap-x-6 gap-y-2">
        <Checkbox name="requires_ack" defaultChecked={announcement?.requires_ack} label="Ask people to confirm they've read it" />
        <Checkbox name="pinned" defaultChecked={announcement?.pinned} label="Pin to the top" />
      </div>

      <Field label="Hide after (optional)" htmlFor={`an-exp-${k}`} hint="After this date it disappears from the board.">
        <DateField id={`an-exp-${k}`} label="Hide after" value={expires} onChange={setExpires} today={today} min={today} className="max-w-48" />
      </Field>

      <Field label={announcement?.attachment_path ? "Replace attachment (optional)" : "Attachment (optional)"} htmlFor={`an-file-${k}`}
        hint="A picture, PDF, Word, Excel or PowerPoint file, up to 3 MB.">
        <input id={`an-file-${k}`} name="attachment" type="file" accept={ATTACHMENT_ACCEPT}
          className="block w-full text-sm text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-accent-50 file:px-3 file:py-2 file:text-sm file:font-medium file:text-accent-700 hover:file:bg-accent-100" />
      </Field>
      {announcement?.attachment_path && <Checkbox name="remove_attachment" label={`Remove the current attachment (${announcement.attachment_name})`} />}

      <SubmitButton pendingText={editing ? "Saving…" : "Posting…"}>{editing ? "Save changes" : "Post announcement"}</SubmitButton>
    </ActionForm>
  );
}
