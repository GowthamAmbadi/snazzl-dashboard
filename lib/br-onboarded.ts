import "server-only";
import type { Onboarded } from "@/lib/br";
import type { brContext } from "@/lib/br-data";

type Ctx = Awaited<ReturnType<typeof brContext>>;
export type OnboardedFilters = Record<string, string | undefined>;
export interface BrandRef { id: string; name: string; list_id: string }

export const ownerDetailsMissing = (o: Onboarded) => !o.owner_name || !o.owner_phone || !o.owner_email;

/**
 * Onboarded brands the signed-in person may see (RLS), with the page's filters applied:
 * q (brand name), person (team member), category, catalogue (done | pending), app (yes | no),
 * mou (yes | no), missing=1 (owner details missing). Used by the page and the Excel export,
 * so both always show the same rows.
 */
export async function loadOnboarded(ctx: Pick<Ctx, "supabase" | "listMembers">, sp: OnboardedFilters) {
  const [{ data }, { data: brands }] = await Promise.all([
    ctx.supabase.from("onboarded_brands").select("*").order("onboarded_on", { ascending: false }),
    ctx.supabase.from("brands").select("id, name, list_id"),
  ]);
  const all = (data ?? []) as Onboarded[];
  const brand = new Map(((brands ?? []) as BrandRef[]).map((b) => [b.id, b]));
  const q = (sp.q ?? "").trim().toLowerCase();
  const personLists = sp.person ? new Set(ctx.listMembers.filter((m) => m.user_id === sp.person).map((m) => m.list_id)) : null;
  const rows = all.filter((o) => {
    const b = brand.get(o.brand_id);
    if (q && !(b?.name ?? "").toLowerCase().includes(q)) return false;
    if (personLists && !(b && personLists.has(b.list_id))) return false;
    if (sp.category && o.category !== sp.category) return false;
    if (sp.catalogue === "done" && o.catalogue_status !== "done") return false;
    if (sp.catalogue === "pending" && o.catalogue_status === "done") return false;
    if (sp.app === "yes" && !o.app_integration) return false;
    if (sp.app === "no" && o.app_integration) return false;
    if (sp.mou === "yes" && !o.mou_path) return false;
    if (sp.mou === "no" && o.mou_path) return false;
    if (sp.missing === "1" && !ownerDetailsMissing(o)) return false;
    return true;
  });
  const filtered = Boolean(q || sp.person || sp.category || sp.catalogue || sp.app || sp.mou || sp.missing);
  return { all, rows, brand, filtered };
}

/** The page's filters as a query string (for the export link). */
export function filterQuery(sp: OnboardedFilters): string {
  const keys = ["q", "person", "category", "catalogue", "app", "mou", "missing"];
  const p = new URLSearchParams();
  for (const k of keys) if (sp[k]) p.set(k, sp[k]!);
  return p.toString();
}
