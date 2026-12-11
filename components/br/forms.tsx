"use client";
import { useState, useTransition } from "react";
import { Copy, Eye, EyeOff } from "lucide-react";
import { addOnboardedBrand, changeStage, createBrand, deleteBrand, moveBackToLeads, moveToOnboarded, revealPassword, saveCatalogue, updateBrand, updateCredential, updateOnboarded } from "@/app/(app)/br/actions";
import { ActionForm, SubmitButton } from "@/components/ui/action-form";
import { DateField } from "@/components/ui/date-field";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { CATEGORIES, PARTNER_STATUS, STAGES, isOnboardedStage, type Brand, type BrandStage, type Credential, type Onboarded } from "@/lib/br";

type Opt = { id: string; name: string };

/**
 * Owner: a Business Relations team member. The head (and Super Admins) pick anyone in the
 * team; a member always adds brands for themselves.
 */
function OwnerField({ team, me, canPick, current, id }: { team: Opt[]; me: Opt; canPick: boolean; current?: string; id: string }) {
  if (!canPick) {
    return (
      <Field label="Owner" htmlFor={id}>
        <input type="hidden" name="owner_id" value={me.id} />
        <Input id={id} value={me.name} readOnly disabled className="bg-slate-50 text-slate-600" />
      </Field>
    );
  }
  return (
    <Field label="Owner" htmlFor={id}>
      <Select id={id} name="owner_id" required defaultValue={current ?? ""}>
        <option value="" disabled>Choose a team member…</option>
        {team.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
      </Select>
    </Field>
  );
}

/** Add or edit a lead. Every field is required. */
export function BrandForm({ team, me, canPickOwner, brand, ownerId, today }: {
  team: Opt[]; me: Opt; canPickOwner: boolean; brand?: Brand; ownerId?: string; today: string;
}) {
  const [last, setLast] = useState(brand?.last_contacted ?? "");
  const [next, setNext] = useState(brand?.next_follow_up ?? "");
  const k = brand?.id ?? "new";
  return (
    <ActionForm action={brand ? updateBrand : createBrand} resetOnSuccess={!brand} className="space-y-3">
      {brand && <input type="hidden" name="id" value={brand.id} />}
      <input type="hidden" name="last_contacted" value={last} />
      <input type="hidden" name="next_follow_up" value={next} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Brand" htmlFor={`bf-name-${k}`}><Input id={`bf-name-${k}`} name="name" required defaultValue={brand?.name} /></Field>
        {(!brand || canPickOwner) && <OwnerField id={`bf-owner-${k}`} team={team} me={me} canPick={canPickOwner} current={ownerId} />}
        <Field label="Lead name" htmlFor={`bf-lead-${k}`}><Input id={`bf-lead-${k}`} name="lead_name" required defaultValue={brand?.lead_name} /></Field>
        <Field label="Role" htmlFor={`bf-role-${k}`}><Input id={`bf-role-${k}`} name="lead_role" required defaultValue={brand?.lead_role} placeholder="e.g. Owner" /></Field>
        <Field label="Phone number" htmlFor={`bf-phone-${k}`}><Input id={`bf-phone-${k}`} name="phone" type="tel" required defaultValue={brand?.phone} /></Field>
        <Field label="Lead status (call result)" htmlFor={`bf-status-${k}`}><Input id={`bf-status-${k}`} name="lead_status" required defaultValue={brand?.lead_status} placeholder="e.g. Not picked, call back" /></Field>
        <Field label="Last contacted"><DateField value={last} today={today} onChange={setLast} required label="Last contacted" /></Field>
        <Field label="Next follow-up"><DateField value={next} onChange={setNext} required label="Next follow-up" /></Field>
        <Field label="Snazzl. POC" htmlFor={`bf-poc-${k}`}><Input id={`bf-poc-${k}`} name="poc" required defaultValue={brand?.poc} /></Field>
        <Field label="Location" htmlFor={`bf-loc-${k}`}><Input id={`bf-loc-${k}`} name="location" required defaultValue={brand?.location} /></Field>
      </div>
      <p className="text-xs text-slate-500">Every field is required.</p>
      <SubmitButton>{brand ? "Save details" : "Add brand"}</SubmitButton>
    </ActionForm>
  );
}

/**
 * A stage change cannot be saved without a remark (enforced by the database too). A lead
 * becomes onboarded only with "Move to onboarded" (it needs the onboarding details), and an
 * onboarded brand leaves Onboarded only with "Move back to leads".
 */
export function StageForm({ brandId, current }: { brandId: string; current: BrandStage }) {
  const onboarded = isOnboardedStage(current);
  const options = STAGES.filter((s) => isOnboardedStage(s.value) === onboarded);
  const [stage, setStage] = useState<BrandStage>(current);
  if (options.length < 2 && onboarded) return null;
  return (
    <ActionForm action={changeStage} className="space-y-3">
      <input type="hidden" name="id" value={brandId} />
      <Field label="New stage" htmlFor="sf-stage">
        <Select id="sf-stage" name="stage" value={stage} onChange={(e) => setStage(e.target.value as BrandStage)}>
          {options.map((s) => <option key={s.value} value={s.value} disabled={s.value === current}>{s.label}{s.value === current ? " (current)" : ""}</option>)}
        </Select>
      </Field>
      <Field label="Remark (required)" htmlFor="sf-remark">
        <Textarea id="sf-remark" name="remark" rows={2} required placeholder="What happened? e.g. Owner agreed to share documents by Friday" />
      </Field>
      <SubmitButton pendingText="Saving…">Change stage</SubmitButton>
      {!onboarded && <p className="text-xs text-slate-500">To onboard this brand, use Move to onboarded.</p>}
    </ActionForm>
  );
}

/**
 * Move a lead to Onboarded in one step. The lead's contact and location are filled in; every
 * field is required. It then shows in Onboarded brands, Catalogues and (for Technology) Partner access.
 */
export function MoveToOnboardedForm({ brand, today }: { brand: Pick<Brand, "id" | "name" | "lead_name" | "lead_role" | "phone" | "location">; today: string }) {
  const [onDate, setOnDate] = useState(today);
  // If the lead is the owner (role "Owner", "Founder"…), their name and phone are the owner's.
  const leadIsOwner = /owner|founder|proprietor/i.test(brand.lead_role);
  const k = `mv-${brand.id}`;
  return (
    <ActionForm action={moveToOnboarded} className="grid gap-3 sm:grid-cols-2">
      <input type="hidden" name="brand_id" value={brand.id} />
      <input type="hidden" name="brand_name" value={brand.name} />
      <input type="hidden" name="onboarded_on" value={onDate} />
      <OnboardedFields o={{ contact: brand.lead_name, area: brand.location, ...(leadIsOwner ? { owner_name: brand.lead_name, owner_phone: brand.phone } : {}) }} k={k} onDate={setOnDate} today={today} />
      <Field label="Remark" htmlFor={`${k}-remark`} className="sm:col-span-2" hint="Saved in the stage history.">
        <Input id={`${k}-remark`} name="remark" maxLength={500} defaultValue="Onboarded" />
      </Field>
      <p className="text-xs text-slate-500 sm:col-span-2">Every field is required. The brand moves to Onboarded brands and Catalogues.</p>
      <div className="sm:col-span-2"><SubmitButton pendingText="Moving…">Move to onboarded</SubmitButton></div>
    </ActionForm>
  );
}

/** BR head / Super Admin: delete a brand completely (from Onboarded brands). */
export function DeleteBrandForm({ brandId, name }: { brandId: string; name: string }) {
  return (
    <ActionForm action={deleteBrand} className="space-y-4">
      <input type="hidden" name="brand_id" value={brandId} />
      <input type="hidden" name="brand_name" value={name} />
      <div className="rounded-lg bg-red-50 px-3 py-2.5 text-[13px] text-red-800">
        <p className="font-medium">This deletes {name} for good:</p>
        <ul className="mt-1 list-disc pl-5">
          <li>its lead details, onboarding details and stage history</li>
          <li>its MOU file and its catalogue row</li>
          <li>its count towards the owner&apos;s onboarded target</li>
        </ul>
        <p className="mt-1.5">Its partner record in Partner access is kept. A copy of what was deleted is kept in the audit log.</p>
      </div>
      <Field label="Why? (required)" htmlFor={`del-${brandId}`}>
        <Input id={`del-${brandId}`} name="reason" required maxLength={500} placeholder="e.g. Duplicate entry" autoComplete="off" />
      </Field>
      <SubmitButton variant="danger" pendingText="Deleting…">Delete {name}</SubmitButton>
    </ActionForm>
  );
}

/** BR head / Super Admin: undo a move to Onboarded. */
export function MoveBackForm({ brandId }: { brandId: string }) {
  return (
    <ActionForm action={moveBackToLeads} className="space-y-3">
      <input type="hidden" name="brand_id" value={brandId} />
      <Field label="Why? (required)" htmlFor={`mb-${brandId}`}>
        <Input id={`mb-${brandId}`} name="remark" required maxLength={500} placeholder="e.g. Moved by mistake" />
      </Field>
      <SubmitButton variant="secondary" pendingText="Moving…">Move back to leads</SubmitButton>
      <p className="text-xs text-slate-500">It returns to the stage it had before, leaves Onboarded brands and Catalogues, and no longer counts towards the onboarded target.</p>
    </ActionForm>
  );
}

/** The onboarded-brand fields, shared by "add" and "edit". Every field is required. */
function OnboardedFields({ o, k, onDate, today }: { o?: Partial<Onboarded>; k: string; onDate: (iso: string) => void; today: string }) {
  return (
    <>
      <Field label="Category" htmlFor={`ob-cat-${k}`}>
        <Select id={`ob-cat-${k}`} name="category" required defaultValue={o?.category ?? ""}>
          <option value="" disabled>Choose…</option>{CATEGORIES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
        </Select>
      </Field>
      <Field label="Contact" htmlFor={`ob-contact-${k}`}><Input id={`ob-contact-${k}`} name="contact" required defaultValue={o?.contact} /></Field>
      <Field label="Area" htmlFor={`ob-area-${k}`}><Input id={`ob-area-${k}`} name="area" required defaultValue={o?.area} /></Field>
      <Field label="Map link" htmlFor={`ob-map-${k}`}><Input id={`ob-map-${k}`} name="map_link" type="url" required defaultValue={o?.map_link} placeholder="https://maps.google.com/…" /></Field>
      <Field label="Onboarded on"><DateField value={o?.onboarded_on ?? today} today={today} onChange={onDate} required label="Onboarded on" /></Field>
      <Field label="Agreement" htmlFor={`ob-agr-${k}`}><Input id={`ob-agr-${k}`} name="agreement" required defaultValue={o?.agreement} placeholder="e.g. Signed 12 Nov" /></Field>
      <Field label="Commission %" htmlFor={`ob-pct-${k}`}><Input id={`ob-pct-${k}`} name="commission_pct" type="number" step="0.5" min={0} max={100} required defaultValue={o?.commission_pct ?? ""} /></Field>
      <Field label="Catalogue" htmlFor={`ob-cs-${k}`}>
        <Select id={`ob-cs-${k}`} name="catalogue_done" required defaultValue={o?.catalogue_status ? (o.catalogue_status === "done" ? "yes" : "no") : ""}>
          <option value="" disabled>Choose…</option><option value="yes">Done</option><option value="no">Not done</option>
        </Select>
      </Field>
      <Field label="App integration" htmlFor={`ob-app-${k}`}>
        <Select id={`ob-app-${k}`} name="app_integration" required defaultValue={o?.app_integration === undefined ? "" : o.app_integration ? "yes" : "no"}>
          <option value="" disabled>Choose…</option><option value="yes">Yes</option><option value="no">No</option>
        </Select>
      </Field>
      <p className="border-t border-slate-100 pt-3 text-[13px] font-semibold text-slate-800 sm:col-span-2">Brand owner</p>
      <Field label="Owner name" htmlFor={`ob-oname-${k}`}><Input id={`ob-oname-${k}`} name="owner_name" required maxLength={200} defaultValue={o?.owner_name} /></Field>
      <Field label="Owner phone" htmlFor={`ob-ophone-${k}`}><Input id={`ob-ophone-${k}`} name="owner_phone" type="tel" required maxLength={60} defaultValue={o?.owner_phone} /></Field>
      <Field label="Owner personal email" htmlFor={`ob-oemail-${k}`} className="sm:col-span-2">
        <Input id={`ob-oemail-${k}`} name="owner_email" type="email" required maxLength={254} defaultValue={o?.owner_email} placeholder="e.g. name@gmail.com" />
      </Field>
    </>
  );
}

export function OnboardedForm({ o, today }: { o: Onboarded; today: string }) {
  const [onDate, setOnDate] = useState(o.onboarded_on);
  return (
    <ActionForm action={updateOnboarded} className="grid gap-3 sm:grid-cols-2">
      <input type="hidden" name="id" value={o.id} />
      <input type="hidden" name="onboarded_on" value={onDate} />
      <OnboardedFields o={o} k={o.id} onDate={setOnDate} today={today} />
      <div className="sm:col-span-2"><SubmitButton>Save</SubmitButton></div>
    </ActionForm>
  );
}

/** Add a brand straight to Onboarded (it also appears in Brand acquisition and Catalogues). */
export function AddOnboardedForm({ team, me, canPickOwner, today }: { team: Opt[]; me: Opt; canPickOwner: boolean; today: string }) {
  const [onDate, setOnDate] = useState(today);
  return (
    <ActionForm action={addOnboardedBrand} resetOnSuccess className="grid gap-3 sm:grid-cols-2">
      <input type="hidden" name="onboarded_on" value={onDate} />
      <Field label="Brand" htmlFor="ao-name"><Input id="ao-name" name="name" required /></Field>
      <OwnerField id="ao-owner" team={team} me={me} canPick={canPickOwner} />
      <OnboardedFields k="new" onDate={setOnDate} today={today} />
      <p className="text-xs text-slate-500 sm:col-span-2">Every field is required.</p>
      <div className="sm:col-span-2"><SubmitButton pendingText="Adding…">Add onboarded brand</SubmitButton></div>
    </ActionForm>
  );
}

/** One catalogue row: Catalogue Done / Not done and App integration Yes / No, saved together. */
export function CatalogueRowForm({ brandId, done, app }: { brandId: string; done: boolean; app: boolean }) {
  return (
    <ActionForm action={saveCatalogue} className="flex flex-wrap items-center justify-end gap-2">
      <input type="hidden" name="brand_id" value={brandId} />
      <Select name="catalogue_done" defaultValue={done ? "yes" : "no"} aria-label="Catalogue" className="h-8 w-32 text-sm">
        <option value="no">Not done</option><option value="yes">Done</option>
      </Select>
      <Select name="app_integration" defaultValue={app ? "yes" : "no"} aria-label="App integration" className="h-8 w-28 text-sm">
        <option value="no">App: No</option><option value="yes">App: Yes</option>
      </Select>
      <SubmitButton size="sm" variant="secondary" pendingText="…">Save</SubmitButton>
    </ActionForm>
  );
}

/** Partner access (Technology head and Super Admins). Every field is required. */
export function CredentialForm({ c }: { c: Credential }) {
  return (
    <ActionForm action={updateCredential} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      <input type="hidden" name="id" value={c.id} />
      <Field label="Contact" htmlFor={`cr-contact-${c.id}`}><Input id={`cr-contact-${c.id}`} name="contact_name" required defaultValue={c.contact_name} /></Field>
      <Field label="Email" htmlFor={`cr-email-${c.id}`}><Input id={`cr-email-${c.id}`} name="email" type="email" required defaultValue={c.email} /></Field>
      <Field label="Phone" htmlFor={`cr-phone-${c.id}`}><Input id={`cr-phone-${c.id}`} name="phone" type="tel" required defaultValue={c.phone} /></Field>
      <Field label="Map link" htmlFor={`cr-map-${c.id}`}><Input id={`cr-map-${c.id}`} name="map_link" type="url" required defaultValue={c.map_link} /></Field>
      <Field label="Status" htmlFor={`cr-status-${c.id}`}>
        <Select id={`cr-status-${c.id}`} name="status" required defaultValue={c.status}>{PARTNER_STATUS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}</Select>
      </Field>
      <Field label={c.has_password ? "New password (leave blank to keep)" : "Password"} htmlFor={`cr-pw-${c.id}`}>
        <Input id={`cr-pw-${c.id}`} name="password" type="password" autoComplete="new-password" required={!c.has_password} />
      </Field>
      <div className="sm:col-span-2 lg:col-span-3"><SubmitButton size="sm">Save</SubmitButton></div>
    </ActionForm>
  );
}

/** Hidden by default; reveals one password for 30 seconds. Each reveal is logged by the database. */
export function PasswordReveal({ id, hasPassword }: { id: string; hasPassword: boolean }) {
  const [shown, setShown] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (!hasPassword) return <span className="text-xs text-slate-400">Not set</span>;
  if (shown) {
    return (
      <span className="inline-flex items-center gap-1.5">
        <code className="rounded bg-amber-50 px-1.5 py-0.5 text-xs text-slate-900">{shown}</code>
        <button type="button" onClick={() => navigator.clipboard.writeText(shown)} className="rounded p-1 text-slate-400 hover:bg-slate-100" aria-label="Copy password"><Copy className="h-3.5 w-3.5" /></button>
        <button type="button" onClick={() => setShown(null)} className="rounded p-1 text-slate-400 hover:bg-slate-100" aria-label="Hide password"><EyeOff className="h-3.5 w-3.5" /></button>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="text-xs tracking-widest text-slate-400">••••••••</span>
      <button type="button" disabled={pending} aria-label="Reveal password"
        onClick={() => start(async () => {
          const r = await revealPassword(id);
          if (r.error) return setError(r.error);
          setError(null);
          setShown(r.password ?? "");
          setTimeout(() => setShown(null), 30_000);
        })}
        className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs text-accent-700 hover:bg-accent-50"><Eye className="h-3.5 w-3.5" />{pending ? "…" : "Reveal"}</button>
      {error && <span className="text-xs text-red-600">{error}</span>}
    </span>
  );
}
