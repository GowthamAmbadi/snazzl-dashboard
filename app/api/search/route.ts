import { NextResponse, type NextRequest } from "next/server";
import { stageInfo, type BrandStage } from "@/lib/br";
import { formatDate, formatDateTime } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";
import { displayName, getViewer } from "@/lib/viewer";

export interface SearchHit { type: string; id: string; title: string; subtitle: string; href: string }

const LIMIT = 6;

/**
 * Search everything the signed-in person can see: people, brands (and onboarded brands' owners),
 * tasks, projects, KPIs, meetings, announcements and partner records. Every query runs as that
 * person, so the database's access rules decide what can be found: nobody finds anything they
 * couldn't already open.
 */
export async function GET(request: NextRequest) {
  const v = await getViewer();
  if (!v) return NextResponse.json({ hits: [] }, { status: 401 });
  // Characters that would change the meaning of the search filter are dropped.
  const q = (request.nextUrl.searchParams.get("q") ?? "").replace(/[%_,()*\\"':]/g, " ").replace(/\s+/g, " ").trim().slice(0, 60);
  if (q.length < 2) return NextResponse.json({ hits: [] });
  const like = `%${q}%`;
  // Quoted, so phrases with spaces work inside or() filters (quotes are stripped from q above).
  const ilikeAny = (cols: string[]) => cols.map((c) => `${c}.ilike."${like}"`).join(",");

  const supabase = await createClient();
  const [people, brands, owners, tasks, projects, kpis, meetings, announcements, partners] = await Promise.all([
    supabase.from("profiles").select("id, full_name, email, job_title").eq("active", true)
      .or(ilikeAny(["full_name", "email", "job_title"])).order("full_name").limit(LIMIT),
    supabase.from("brands").select("id, name, stage, lead_name, location")
      .or(ilikeAny(["name", "lead_name", "phone", "location"])).order("name").limit(LIMIT),
    supabase.from("onboarded_brands").select("brand_id, owner_name, owner_email, contact")
      .or(ilikeAny(["owner_name", "owner_email", "owner_phone", "contact"])).limit(LIMIT),
    supabase.from("tasks").select("id, title, status, due_date, assignee_id").ilike("title", like)
      .order("due_date", { ascending: true, nullsFirst: false }).limit(LIMIT),
    supabase.from("projects").select("id, name, status, department_id").ilike("name", like).order("name").limit(LIMIT),
    supabase.from("kpis").select("id, name, department_id").ilike("name", like).order("name").limit(LIMIT),
    supabase.from("meetings").select("id, title, starts_at").ilike("title", like).order("starts_at", { ascending: false }).limit(LIMIT),
    supabase.from("announcements").select("id, title, created_at").or(ilikeAny(["title", "body"]))
      .order("created_at", { ascending: false }).limit(LIMIT),
    supabase.from("partner_credentials").select("id, brand_name, contact_name, status")
      .or(ilikeAny(["brand_name", "contact_name", "email", "phone"])).order("brand_name").limit(LIMIT),
  ]);

  const dept = new Map(v.departments.map((d) => [d.id, d]));
  const hits: SearchHit[] = [];

  for (const p of people.data ?? []) {
    hits.push({ type: "People", id: p.id, title: displayName(p), subtitle: [p.job_title, p.email].filter(Boolean).join(" · "), href: `/profile/${p.id}` });
  }
  const brandIds = new Set<string>();
  for (const b of brands.data ?? []) {
    brandIds.add(b.id);
    hits.push({ type: "Brands", id: b.id, title: b.name, subtitle: [stageInfo(b.stage as BrandStage).label, b.lead_name, b.location].filter(Boolean).join(" · "), href: `/br/brands/${b.id}` });
  }
  // Onboarded brands found by their owner's name, email or phone.
  const ownerHits = (owners.data ?? []).filter((o) => !brandIds.has(o.brand_id));
  if (ownerHits.length) {
    const { data: names } = await supabase.from("brands").select("id, name").in("id", ownerHits.map((o) => o.brand_id));
    const nameOf = new Map((names ?? []).map((b) => [b.id, b.name]));
    for (const o of ownerHits) {
      if (!nameOf.has(o.brand_id)) continue;
      hits.push({ type: "Brands", id: o.brand_id, title: nameOf.get(o.brand_id)!, subtitle: `Onboarded · owner ${[o.owner_name, o.owner_email].filter(Boolean).join(" · ") || o.contact}`, href: `/br/brands/${o.brand_id}` });
    }
  }
  const statusLabel: Record<string, string> = { todo: "To do", in_progress: "In progress", in_review: "In review", blocked: "Blocked", done: "Done" };
  for (const t of tasks.data ?? []) {
    hits.push({ type: "Tasks", id: t.id, title: t.title, subtitle: [statusLabel[t.status] ?? t.status, t.due_date ? `due ${formatDate(t.due_date)}` : ""].filter(Boolean).join(" · "), href: `/tasks/${t.id}` });
  }
  for (const p of projects.data ?? []) {
    const d = dept.get(p.department_id);
    if (!d) continue;
    hits.push({ type: "Projects", id: p.id, title: p.name, subtitle: `${d.name} · ${p.status}`, href: `/departments/${d.slug}/projects/${p.id}` });
  }
  for (const k of kpis.data ?? []) {
    hits.push({ type: "KPIs", id: k.id, title: k.name, subtitle: dept.get(k.department_id)?.name ?? "", href: `/kpis/${k.id}` });
  }
  for (const m of meetings.data ?? []) {
    hits.push({ type: "Meetings", id: m.id, title: m.title, subtitle: formatDateTime(m.starts_at), href: "/meetings" });
  }
  for (const a of announcements.data ?? []) {
    hits.push({ type: "Announcements", id: a.id, title: a.title, subtitle: formatDateTime(a.created_at), href: `/announcements#a-${a.id}` });
  }
  for (const c of partners.data ?? []) {
    hits.push({ type: "Partner access", id: c.id, title: c.brand_name, subtitle: [c.contact_name, c.status.replace(/_/g, " ")].filter(Boolean).join(" · "), href: "/partners" });
  }
  return NextResponse.json({ hits }, { headers: { "cache-control": "no-store" } });
}
