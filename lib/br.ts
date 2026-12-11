// Business Relations labels and types (mirror supabase/migrations/*_phase4_*).
import type { Tone } from "@/components/ui/badge";

export type BrandStage = "not_set" | "follow_up_required" | "re_approach_required" | "documents_to_be_signed" | "onboarded" | "catalogue_uploaded" | "denied_partnership";
export type BrandCategory = "men" | "women" | "kids" | "mixed" | "other";
export type CatalogueStatus = "pending" | "half_done" | "done";
export type PartnerStatus = "details_needed" | "ready_to_onboard" | "onboarded";

export const STAGES: { value: BrandStage; label: string; tone: Tone }[] = [
  { value: "not_set", label: "Not set", tone: "slate" },
  { value: "follow_up_required", label: "Follow Up Required", tone: "amber" },
  { value: "re_approach_required", label: "Re Approach Required", tone: "orange" },
  { value: "documents_to_be_signed", label: "Documents to be signed", tone: "violet" },
  { value: "onboarded", label: "Onboarded", tone: "green" },
  { value: "catalogue_uploaded", label: "Catalogue Uploaded", tone: "accent" },
  { value: "denied_partnership", label: "Denied Partnership", tone: "red" },
];
/** Onboarded and Catalogue uploaded: the brand is in Onboarded brands, not in the open leads. */
export const ONBOARDED_STAGES: BrandStage[] = ["onboarded", "catalogue_uploaded"];
export const isOnboardedStage = (s: BrandStage) => ONBOARDED_STAGES.includes(s);

export const stageInfo = (s: BrandStage) => STAGES.find((x) => x.value === s) ?? STAGES[0];

export const CATEGORIES: { value: BrandCategory; label: string }[] = [
  { value: "men", label: "Men" }, { value: "women", label: "Women" }, { value: "kids", label: "Kids" },
  { value: "mixed", label: "Mixed" }, { value: "other", label: "Other" },
];
/** Catalogue is Done or Not done ("half done" from old records counts as not done). */
export const CATALOGUE: { value: CatalogueStatus; label: string; tone: Tone }[] = [
  { value: "pending", label: "Not done", tone: "slate" },
  { value: "done", label: "Done", tone: "green" },
];
export const catalogueLabel = (s: CatalogueStatus) => (s === "done" ? "Done" : "Not done");
// Partner status colours from the brief: orange, blue, green (always with a label).
export const PARTNER_STATUS: { value: PartnerStatus; label: string; tone: Tone; hint: string }[] = [
  { value: "details_needed", label: "Details needed", tone: "orange", hint: "BR updates partner details" },
  { value: "ready_to_onboard", label: "Ready to onboard", tone: "blue", hint: "Operations has updated the catalogue" },
  { value: "onboarded", label: "Onboarded", tone: "green", hint: "Catalogue onboarding complete" },
];

export interface Brand {
  id: string; list_id: string; name: string; stage: BrandStage; remarks: string; lead_name: string; lead_role: string;
  phone: string; lead_status: string; last_contacted: string | null; next_follow_up: string | null; poc: string;
  location: string; sheet: string; created_at: string; updated_at: string;
}
export interface BrandList { id: string; name: string }
export interface Onboarded {
  id: string; brand_id: string; category: BrandCategory | null; contact: string; area: string; map_link: string;
  onboarded_on: string; agreement: string; commission_pct: number | null; catalogue_status: CatalogueStatus; app_integration: boolean;
  /** The brand's own owner (not the Snazzl. team member who owns the lead). */
  owner_name: string; owner_phone: string; owner_email: string;
  /** The signed MOU in private storage (mou/<brand id>/...), or null. */
  mou_path: string | null; mou_name: string; mou_uploaded_by: string | null; mou_uploaded_at: string | null;
}

/** MOU files: PDF, Word or a photo, up to 20 MB (the storage bucket enforces the same). */
export const MOU_TYPES = [
  "application/pdf", "image/jpeg", "image/png", "image/webp", "image/heic",
  "application/msword", "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
];
export const MOU_MAX_BYTES = 20 * 1024 * 1024;
export interface Credential {
  /** brand_id is null when the brand was deleted; brand_name is kept on the partner record. */
  id: string; brand_id: string | null; brand_name: string; contact_name: string; email: string; phone: string; map_link: string; status: PartnerStatus; has_password: boolean;
}

/** Only http(s) links are rendered as links (map links come from a spreadsheet). */
export function safeLink(url: string): string | null {
  try {
    const u = new URL(url.trim());
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : null;
  } catch {
    return null;
  }
}
