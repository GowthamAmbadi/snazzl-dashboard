import { PillTabs } from "@/components/ui/pill-tabs";
import type { Viewer } from "@/lib/viewer";

/** BR head and Super Admins: the whole department. */
const MANAGER_TABS = [
  { href: "/br", label: "Overview" },
  { href: "/br/brands", label: "Brand acquisition" },
  { href: "/br/onboarded", label: "Onboarded brands" },
  { href: "/br/catalogues", label: "Catalogues" },
  { href: "/br/expenses", label: "Expenses" },
  { href: "/kpis/targets?dept=business-relations", label: "Weekly targets" },
  { href: "/departments/business-relations", label: "Tasks" },
  { href: "/meetings", label: "Meetings" },
];

/** BR team members: the same dashboard, showing only their own leads, brands and catalogues. */
const MEMBER_TABS = [
  { href: "/br", label: "Overview" },
  { href: "/br/brands", label: "Brand acquisition" },
  { href: "/br/onboarded", label: "Onboarded brands" },
  { href: "/br/catalogues", label: "Catalogues" },
  { href: "/tasks", label: "Tasks" },
  { href: "/meetings", label: "Meetings" },
];

export function BrTabs({ active, manager }: { active: string; manager: boolean; v?: Viewer }) {
  return <PillTabs tabs={manager ? MANAGER_TABS : MEMBER_TABS} active={active} className="mb-5" />;
}
