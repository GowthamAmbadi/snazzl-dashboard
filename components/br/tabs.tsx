import { PillTabs } from "@/components/ui/pill-tabs";
import { MyWorkTabs } from "@/components/shell/my-work-tabs";
import type { Viewer } from "@/lib/viewer";

const MANAGER_TABS = [
  { href: "/br", label: "Overview" },
  { href: "/departments/business-relations", label: "Tasks" },
  { href: "/br/brands", label: "Brand acquisition" },
  { href: "/br/onboarded", label: "Onboarded brands" },
  { href: "/br/credentials", label: "Partner access" },
  { href: "/br/catalogues", label: "Catalogues" },
  { href: "/br/expenses", label: "Expenses" },
  { href: "/kpis/targets?dept=business-relations", label: "Weekly targets" },
  { href: "/br/team", label: "Team" },
  { href: "/meetings", label: "Meetings" },
];

/** BR head / Super Admin: the sample's pill tabs. BR team members: their "My work" tabs. */
export function BrTabs({ active, manager, v }: { active: string; manager: boolean; v?: Viewer }) {
  if (!manager) return v ? <MyWorkTabs v={v} active={active} /> : null;
  return <PillTabs tabs={MANAGER_TABS} active={active} className="mb-5" />;
}
