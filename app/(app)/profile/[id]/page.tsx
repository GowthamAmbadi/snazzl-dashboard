import { notFound } from "next/navigation";
import { Cake, Mail, Phone } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { LinkButton } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { formatDate, initials, todayIST } from "@/lib/format";
import { ageFrom, birthdayLabel } from "@/lib/profile";
import { createClient } from "@/lib/supabase/server";
import type { Profile } from "@/lib/types";
import { displayName, requireViewer } from "@/lib/viewer";

export const metadata = { title: "Profile" };

export default async function ProfilePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const v = await requireViewer();
  const supabase = await createClient();
  // Date of birth comes back only when the database allows it (self, Super Admin, their head).
  const [{ data: person }, { data: members }, { data: priv }] = await Promise.all([
    supabase.from("profiles").select("*").eq("id", id).maybeSingle<Profile>(),
    supabase.from("department_members").select("department_id, is_head").eq("user_id", id),
    supabase.from("profile_private").select("date_of_birth").eq("user_id", id).maybeSingle(),
  ]);
  if (!person) notFound();
  const name = displayName(person);
  const depts = (members ?? []).map((m) => ({ name: v.departments.find((d) => d.id === m.department_id)?.name ?? "", head: m.is_head })).filter((d) => d.name);
  const dob = priv?.date_of_birth as string | undefined;

  return (
    <div className="max-w-3xl">
      <Card className="overflow-hidden">
        <div className="h-24 bg-gradient-to-r from-accent-100 via-accent-50 to-white" />
        <div className="px-6 pb-7 sm:px-8">
          <div className="-mt-12 flex flex-wrap items-end justify-between gap-4">
            {person.avatar_url
              // eslint-disable-next-line @next/next/no-img-element
              ? <img src={person.avatar_url} alt="" referrerPolicy="no-referrer" className="h-24 w-24 rounded-full border-4 border-white object-cover" />
              : <span className="flex h-24 w-24 items-center justify-center rounded-full border-4 border-white bg-accent-100 text-2xl font-semibold text-accent-700">{initials(name)}</span>}
            {id === v.id && <LinkButton href="/profile" variant="secondary">Edit profile</LinkButton>}
          </div>
          <h1 className="mt-4 text-2xl font-semibold tracking-tight text-slate-900">{name}</h1>
          <p className="mt-0.5 text-[15px] text-slate-600">{person.job_title || <span className="text-slate-400">No job title yet</span>}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {person.is_super_admin && <Badge tone="accent">Super Admin</Badge>}
            {depts.map((d) => <Badge key={d.name}>{d.name}{d.head ? " · Head" : ""}</Badge>)}
            {!person.active && <Badge tone="red">Deactivated</Badge>}
          </div>
          {person.bio && <p className="mt-5 whitespace-pre-line text-sm leading-6 text-slate-700">{person.bio}</p>}

          <dl className="mt-6 grid gap-4 border-t border-slate-100 pt-6 text-sm sm:grid-cols-2">
            <div className="flex items-start gap-3"><Mail className="mt-0.5 h-4 w-4 text-slate-400" /><div><dt className="text-xs text-slate-500">Email</dt><dd><a href={`mailto:${person.email}`} className="text-slate-900 hover:text-accent-700">{person.email}</a></dd></div></div>
            <div className="flex items-start gap-3"><Phone className="mt-0.5 h-4 w-4 text-slate-400" /><div><dt className="text-xs text-slate-500">Work phone</dt><dd>{person.work_phone ? <a href={`tel:${person.work_phone.replace(/[^0-9+]/g, "")}`} className="text-slate-900 hover:text-accent-700">{person.work_phone}</a> : <span className="text-slate-400">Not added</span>}</dd></div></div>
            {dob && (
              <div className="flex items-start gap-3"><Cake className="mt-0.5 h-4 w-4 text-slate-400" /><div><dt className="text-xs text-slate-500">Date of birth <span className="text-slate-400">(private)</span></dt><dd className="text-slate-900">{birthdayLabel(dob)} {dob.slice(0, 4)} · {ageFrom(dob, todayIST())} years</dd></div></div>
            )}
            <div className="flex items-start gap-3"><span className="mt-0.5 h-4 w-4" /><div><dt className="text-xs text-slate-500">At Snazzl. since</dt><dd className="text-slate-900">{formatDate(person.created_at.slice(0, 10))}</dd></div></div>
          </dl>
        </div>
      </Card>
    </div>
  );
}
