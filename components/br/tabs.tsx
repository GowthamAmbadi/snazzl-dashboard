import Link from "next/link";
import { cn } from "@/components/ui/cn";

const MANAGER_TABS = [
  { href: "/br", label: "Overview" },
  { href: "/departments/business-relations", label: "Tasks" },
  { href: "/br/brands", label: "Brand acquisition" },
  { href: "/br/onboarded", label: "Onboarded brands" },
  { href: "/br/credentials", label: "Partner credentials" },
  { href: "/br/expenses", label: "Expenses" },
  { href: "/kpis/targets?dept=business-relations", label: "Weekly targets" },
  { href: "/br/team", label: "Team" },
];
const MEMBER_TABS = [
  { href: "/br/brands", label: "My brands" },
  { href: "/br/onboarded", label: "Onboarded" },
  { href: "/br/credentials", label: "Partners" },
];

export function BrTabs({ active, manager }: { active: string; manager: boolean }) {
  const tabs = manager ? MANAGER_TABS : MEMBER_TABS;
  return (
    <nav className="scroll-thin -mx-1 mb-6 flex gap-1 overflow-x-auto border-b border-slate-200 px-1" aria-label="Business Relations">
      {tabs.map((t) => (
        <Link key={t.href} href={t.href} aria-current={active === t.href ? "page" : undefined}
          className={cn("-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-sm",
            active === t.href ? "border-accent-600 font-medium text-accent-700" : "border-transparent text-slate-500 hover:text-slate-800")}>
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
