import type { Viewer } from "@/lib/viewer";

export interface NavItem { href: string; label: string; match?: string[]; /** A number shown next to the label (e.g. unread). */ count?: number }
export interface NavSection { title?: string; items: NavItem[] }
export interface Tab { href: string; label: string }

/** Team member = not Super Admin and not a department head (Finance may still have money pages). */
export const isTeamMember = (v: Viewer) => !v.isSuperAdmin && v.headOf.length === 0;

function memberships(v: Viewer) {
  const mine = v.departments.filter((d) => v.memberships.some((m) => m.department_id === d.id));
  return {
    projects: mine.some((d) => d.uses_projects),
    br: mine.some((d) => d.kind === "business_relations"),
    catalogue: mine.some((d) => d.catalogue_team),
  };
}

/** The tabs inside "My work" for a team member (the sample's member view). */
export function myWorkTabs(v: Viewer): Tab[] {
  const m = memberships(v);
  // Business Relations members have their own "Business Relations" section in the sidebar.
  const tabs: Tab[] = [{ href: "/my-day", label: "My day" }];
  tabs.push({ href: "/tasks", label: "My tasks" });
  if (m.projects) tabs.push({ href: "/projects", label: "Projects" });
  if (m.catalogue && !m.br) tabs.push({ href: "/br/catalogues", label: "Catalogues" });
  tabs.push({ href: "/meetings", label: "Meetings" });
  tabs.push({ href: "/claims", label: m.br ? "My expenses" : "Claims" });
  tabs.push({ href: "/leave", label: "Leave & WFH" });
  return tabs;
}

/** Sidebar entries. Hiding a link is a convenience; the database enforces access. */
export function navFor(v: Viewer, counts: { announcements?: number } = {}): NavSection[] {
  const announcements: NavItem = { href: "/announcements", label: "Announcements", count: counts.announcements || undefined };
  if (isTeamMember(v)) {
    const tabs = myWorkTabs(v);
    const items: NavItem[] = [{ href: "/my-day", label: "My work", match: [...tabs.map((t) => t.href), "/tasks/", "/notifications"] }];
    if (memberships(v).br) items.push({ href: "/br", label: "Business Relations" });
    items.push(announcements);
    return [{ items }];
  }

  const items: NavItem[] = [{ href: "/overview", label: "Overview" }, announcements];
  if (v.isSuperAdmin) {
    items.push({ href: "/departments", label: "Departments", match: ["/departments", "/br"] });
  } else {
    const heads = v.departments.filter((d) => v.headOf.includes(d.id));
    for (const d of heads) {
      const br = d.kind === "business_relations";
      items.push({
        href: br ? "/br" : `/departments/${d.slug}`,
        label: heads.length > 1 ? d.name : "My department",
        match: br ? ["/br", `/departments/${d.slug}`] : [`/departments/${d.slug}`],
      });
    }
  }
  items.push(
    { href: "/kpis", label: "KPIs" },
    { href: "/tasks", label: "Tasks" },
    // Budgets are for Super Admins only; heads approve their team's claims instead.
    v.isSuperAdmin ? { href: "/budget", label: "Budget" } : { href: "/approvals", label: "Approvals" },
    { href: "/people", label: "People" },
    // Attendance: marking, the register and leave/WFH approvals are for Super Admins only.
    ...(v.isSuperAdmin ? [{ href: "/attendance", label: "Attendance" }] : []),
    { href: "/meetings", label: "Meetings" },
  );
  // Catalogues: the catalogue team's head, the Business Relations head and the Super Admin.
  const catalogueHead = v.departments.some((d) => d.catalogue_team && v.headOf.includes(d.id));
  const brHead = v.departments.some((d) => d.kind === "business_relations" && v.headOf.includes(d.id));
  if (catalogueHead || brHead || v.isSuperAdmin) items.push({ href: "/br/catalogues", label: "Catalogues" });
  // Partner access (partner logins): Technology heads and Super Admins.
  if (v.isSuperAdmin || v.departments.some((d) => d.uses_projects && v.headOf.includes(d.id))) items.push({ href: "/partners", label: "Partner access" });

  const sections: NavSection[] = [{ items }, { title: "You", items: [{ href: "/my-day", label: "My day" }, { href: "/claims", label: "My claims" }, { href: "/leave", label: "Leave & WFH" }] }];
  if (v.isSuperAdmin) {
    sections.push({
      title: "Admin",
      items: [
        { href: "/admin/users", label: "People & access" },
        { href: "/admin/departments", label: "Department settings" },
        ...(v.setupComplete ? [] : [{ href: "/setup", label: "Finish setup" }]),
      ],
    });
  }
  return sections;
}
