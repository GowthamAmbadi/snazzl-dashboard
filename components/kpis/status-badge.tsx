import { CircleAlert, CircleCheck, CircleDashed, TriangleAlert } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import type { KpiStatus } from "@/lib/kpi";

// Status is never colour alone: each state has its own icon and label.
const MAP = {
  on_track: { tone: "green", label: "On track", Icon: CircleCheck },
  at_risk: { tone: "amber", label: "At risk", Icon: TriangleAlert },
  off_track: { tone: "red", label: "Off track", Icon: CircleAlert },
  no_data: { tone: "slate", label: "No data", Icon: CircleDashed },
} as const;

export function KpiStatusBadge({ status }: { status: KpiStatus }) {
  const { tone, label, Icon } = MAP[status];
  return <Badge tone={tone}><Icon className="h-3 w-3" aria-hidden />{label}</Badge>;
}
