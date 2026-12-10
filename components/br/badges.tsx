import { Badge } from "@/components/ui/badge";
import { CATALOGUE, PARTNER_STATUS, stageInfo, type BrandStage, type CatalogueStatus, type PartnerStatus } from "@/lib/br";

export function StageBadge({ stage }: { stage: BrandStage }) {
  const s = stageInfo(stage);
  return <Badge tone={s.tone}>{s.label}</Badge>;
}
export function CatalogueBadge({ status }: { status: CatalogueStatus }) {
  const c = CATALOGUE.find((x) => x.value === (status === "done" ? "done" : "pending"))!;
  return <Badge tone={c.tone}>{c.label}</Badge>;
}
export function PartnerStatusBadge({ status }: { status: PartnerStatus }) {
  const p = PARTNER_STATUS.find((x) => x.value === status)!;
  return <span title={p.hint}><Badge tone={p.tone}><span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden />{p.label}</Badge></span>;
}
