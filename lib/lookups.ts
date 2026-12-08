import "server-only";
import type { createClient } from "@/lib/supabase/server";
import { getMembers, getPeople, getProjects } from "@/lib/queries";
import type { Department, Profile, Project } from "@/lib/types";
import { displayName } from "@/lib/viewer";

type Supa = Awaited<ReturnType<typeof createClient>>;

/** Names and option lists used by task screens. Everything is read under the viewer's RLS. */
export async function loadLookups(supabase: Supa, departments: Department[], opts: { projectsFor?: string } = {}) {
  const [people, members, projects] = await Promise.all([
    getPeople(supabase), getMembers(supabase), getProjects(supabase, opts.projectsFor),
  ]);
  const peopleName: Record<string, string> = {};
  for (const p of people.list) peopleName[p.id] = displayName(p);
  const projectName: Record<string, string> = {};
  for (const p of projects) projectName[p.id] = p.name;
  const deptName: Record<string, string> = {};
  for (const d of departments) deptName[d.id] = d.name;

  const peopleByDept: Record<string, { id: string; name: string }[]> = {};
  const membersByDept: Record<string, Profile[]> = {};
  for (const m of members) {
    const p = people.byId.get(m.user_id);
    if (!p || !p.active) continue;
    (peopleByDept[m.department_id] ??= []).push({ id: p.id, name: displayName(p) });
    (membersByDept[m.department_id] ??= []).push(p);
  }
  for (const k of Object.keys(peopleByDept)) peopleByDept[k].sort((a, b) => a.name.localeCompare(b.name));

  const projectsByDept: Record<string, { id: string; name: string }[]> = {};
  for (const p of projects.filter((x: Project) => x.status === "active" || x.status === "on_hold")) {
    (projectsByDept[p.department_id] ??= []).push({ id: p.id, name: p.name });
  }
  return { people, members, projects, peopleName, projectName, deptName, peopleByDept, membersByDept, projectsByDept };
}
