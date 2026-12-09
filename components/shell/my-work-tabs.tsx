import { PillTabs } from "@/components/ui/pill-tabs";
import { isTeamMember, myWorkTabs } from "@/lib/nav";
import type { Viewer } from "@/lib/viewer";

/** Team members' "My work" header tabs; renders nothing for managers. */
export function MyWorkTabs({ v, active }: { v: Viewer; active?: string }) {
  if (!isTeamMember(v)) return null;
  return <PillTabs tabs={myWorkTabs(v)} active={active} className="mb-5" />;
}
