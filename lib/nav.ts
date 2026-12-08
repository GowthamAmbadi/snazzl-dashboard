import type { Viewer } from "@/lib/viewer";
import { isHead } from "@/lib/viewer";

export type NavIcon =
  | "home" | "tasks" | "projects" | "departments" | "department" | "users" | "settings" | "activity" | "bell" | "setup"
  | "overview" | "kpis" | "meetings" | "budget" | "settlements" | "people" | "claims" | "br" | "catalogues";

export interface NavItem { href: string; label: string; icon: NavIcon }
export interface NavSection { title?: string; items: NavItem[] }

/** Sidebar entries for the viewer. Hiding a link is a convenience; the database enforces access. */
export function navFor(v: Viewer): NavSection[] {
  const headDepts = v.departments.filter((d) => v.headOf.includes(d.id));
  const manager = v.isSuperAdmin || headDepts.length > 0;
  const main: NavItem[] = manager
    ? [{ href: "/overview", label: "Overview", icon: "overview" }, { href: "/my-day", label: "My day", icon: "home" }]
    : [{ href: "/my-day", label: "My day", icon: "home" }];

  if (v.isSuperAdmin) {
    main.push({ href: "/departments", label: "Departments", icon: "departments" });
    main.push({ href: "/tasks", label: "Tasks", icon: "tasks" });
  } else if (isHead(v)) {
    // The BR head's department lives in the Business Relations workspace (with a Tasks tab).
    for (const d of headDepts.filter((x) => x.kind !== "business_relations")) main.push({ href: `/departments/${d.slug}`, label: d.name, icon: "department" });
    main.push({ href: "/tasks", label: "Tasks", icon: "tasks" });
  } else {
    main.push({ href: "/tasks", label: "My tasks", icon: "tasks" });
  }

  const memberOfProjectDept = v.memberships.some(
    (m) => !m.is_head && v.departments.find((d) => d.id === m.department_id)?.uses_projects,
  );
  if (!v.isSuperAdmin && memberOfProjectDept) main.push({ href: "/projects", label: "Projects", icon: "projects" });
  const br = v.departments.find((d) => d.kind === "business_relations");
  const brManager = !!br && (v.isSuperAdmin || v.headOf.includes(br.id));
  const brMember = !!br && v.memberships.some((m) => m.department_id === br.id);
  if (brManager) main.push({ href: "/br", label: "Business Relations", icon: "br" });
  else if (brMember) main.push({ href: "/br/brands", label: "My brands", icon: "br" });
  const catalogueTeam = v.departments.some((d) => d.catalogue_team && v.memberships.some((m) => m.department_id === d.id));
  if (catalogueTeam) main.push({ href: "/br/catalogues", label: "Catalogues", icon: "catalogues" });
  if (manager) main.push({ href: "/kpis", label: "KPIs", icon: "kpis" });
  main.push({ href: "/meetings", label: "Meetings", icon: "meetings" });
  if (manager || v.isFinance) {
    main.push({ href: "/budget", label: "Budget", icon: "budget" });
    main.push({ href: "/settlements", label: "Settlements", icon: "settlements" });
  }
  if (manager) main.push({ href: "/people", label: "People", icon: "people" });
  main.push({ href: "/claims", label: manager || v.isFinance ? "My claims" : brMember ? "My expenses" : "Claims", icon: "claims" });

  const sections: NavSection[] = [{ items: main }];
  if (v.isSuperAdmin) {
    sections.push({
      title: "Admin",
      items: [
        { href: "/admin/users", label: "People & access", icon: "users" },
        { href: "/admin/departments", label: "Department settings", icon: "settings" },
        { href: "/admin/activity", label: "Activity log", icon: "activity" },
        ...(v.setupComplete ? [] : [{ href: "/setup", label: "Finish setup", icon: "setup" as const }]),
      ],
    });
  }
  return sections;
}
