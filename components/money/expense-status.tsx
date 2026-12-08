import { CircleCheck, CircleDashed, CircleX, Wallet } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { STATUS_LABEL, type ExpenseStatus } from "@/lib/money";

const MAP = {
  submitted: { tone: "amber", Icon: CircleDashed },
  approved: { tone: "blue", Icon: CircleCheck },
  rejected: { tone: "red", Icon: CircleX },
  paid: { tone: "green", Icon: Wallet },
} as const;

export function ExpenseStatusBadge({ status }: { status: ExpenseStatus }) {
  const { tone, Icon } = MAP[status];
  return <Badge tone={tone}><Icon className="h-3 w-3" aria-hidden />{STATUS_LABEL[status]}</Badge>;
}
