"use client";
import { useState, useTransition } from "react";
import { Copy, Eye, EyeOff, X } from "lucide-react";
import { addListMember, changeStage, createBrand, createList, markCatalogueUpdated, removeListMember, revealPassword, updateBrand, updateCredential, updateOnboarded } from "@/app/(app)/br/actions";
import { ActionForm, SubmitButton } from "@/components/ui/action-form";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { CATALOGUE, CATEGORIES, PARTNER_STATUS, STAGES, type Brand, type BrandStage, type Credential, type Onboarded } from "@/lib/br";

type Opt = { id: string; name: string };

export function BrandForm({ lists, brand, canMove }: { lists: Opt[]; brand?: Brand; canMove?: boolean }) {
  return (
    <ActionForm action={brand ? updateBrand : createBrand} resetOnSuccess={!brand} className="space-y-3">
      {brand && <input type="hidden" name="id" value={brand.id} />}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Brand" htmlFor="bf-name"><Input id="bf-name" name="name" required defaultValue={brand?.name} /></Field>
        {(!brand || canMove) && (
          <Field label="List" htmlFor="bf-list">
            <Select id="bf-list" name="list_id" required defaultValue={brand?.list_id ?? lists[0]?.id}>
              {lists.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </Select>
          </Field>
        )}
        <Field label="Lead name" htmlFor="bf-lead"><Input id="bf-lead" name="lead_name" defaultValue={brand?.lead_name} /></Field>
        <Field label="Role" htmlFor="bf-role"><Input id="bf-role" name="lead_role" defaultValue={brand?.lead_role} placeholder="e.g. Owner" /></Field>
        <Field label="Phone number" htmlFor="bf-phone"><Input id="bf-phone" name="phone" type="tel" defaultValue={brand?.phone} /></Field>
        <Field label="Lead status (call result)" htmlFor="bf-status"><Input id="bf-status" name="lead_status" defaultValue={brand?.lead_status} placeholder="e.g. Not picked, call back" /></Field>
        <Field label="Last contacted" htmlFor="bf-last"><Input id="bf-last" name="last_contacted" type="date" defaultValue={brand?.last_contacted ?? ""} /></Field>
        <Field label="Next follow-up" htmlFor="bf-next"><Input id="bf-next" name="next_follow_up" type="date" defaultValue={brand?.next_follow_up ?? ""} /></Field>
        <Field label="Snazzl. POC" htmlFor="bf-poc"><Input id="bf-poc" name="poc" defaultValue={brand?.poc} /></Field>
        <Field label="Location" htmlFor="bf-loc"><Input id="bf-loc" name="location" defaultValue={brand?.location} /></Field>
        <Field label="Sheet" htmlFor="bf-sheet" hint="Source sheet from the Excel file"><Input id="bf-sheet" name="sheet" defaultValue={brand?.sheet} /></Field>
      </div>
      <SubmitButton>{brand ? "Save details" : "Add brand"}</SubmitButton>
    </ActionForm>
  );
}

/** A stage change cannot be saved without a remark (enforced by the database too). */
export function StageForm({ brandId, current }: { brandId: string; current: BrandStage }) {
  const [stage, setStage] = useState<BrandStage>(current);
  return (
    <ActionForm action={changeStage} className="space-y-3">
      <input type="hidden" name="id" value={brandId} />
      <Field label="New stage" htmlFor="sf-stage">
        <Select id="sf-stage" name="stage" value={stage} onChange={(e) => setStage(e.target.value as BrandStage)}>
          {STAGES.map((s) => <option key={s.value} value={s.value} disabled={s.value === current}>{s.label}{s.value === current ? " (current)" : ""}</option>)}
        </Select>
      </Field>
      <Field label="Remark (required)" htmlFor="sf-remark">
        <Textarea id="sf-remark" name="remark" rows={2} required placeholder="What happened? e.g. Owner agreed to share documents by Friday" />
      </Field>
      <SubmitButton pendingText="Saving…">Change stage</SubmitButton>
      {stage === "onboarded" && current !== "onboarded" && <p className="text-xs text-slate-500">Moving to Onboarded creates its onboarded-brand and partner records.</p>}
    </ActionForm>
  );
}

export function OnboardedForm({ o }: { o: Onboarded }) {
  return (
    <ActionForm action={updateOnboarded} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <input type="hidden" name="id" value={o.id} />
      <Field label="Category" htmlFor={`ob-cat-${o.id}`}>
        <Select id={`ob-cat-${o.id}`} name="category" defaultValue={o.category ?? ""}><option value="">Not set</option>{CATEGORIES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}</Select>
      </Field>
      <Field label="Contact" htmlFor={`ob-contact-${o.id}`}><Input id={`ob-contact-${o.id}`} name="contact" defaultValue={o.contact} /></Field>
      <Field label="Area" htmlFor={`ob-area-${o.id}`}><Input id={`ob-area-${o.id}`} name="area" defaultValue={o.area} /></Field>
      <Field label="Map link" htmlFor={`ob-map-${o.id}`}><Input id={`ob-map-${o.id}`} name="map_link" type="url" defaultValue={o.map_link} placeholder="https://maps.google.com/…" /></Field>
      <Field label="Onboarded on" htmlFor={`ob-date-${o.id}`}><Input id={`ob-date-${o.id}`} name="onboarded_on" type="date" defaultValue={o.onboarded_on} /></Field>
      <Field label="Agreement" htmlFor={`ob-agr-${o.id}`}><Input id={`ob-agr-${o.id}`} name="agreement" defaultValue={o.agreement} placeholder="e.g. Signed 12 Nov" /></Field>
      <Field label="Commission %" htmlFor={`ob-pct-${o.id}`}><Input id={`ob-pct-${o.id}`} name="commission_pct" type="number" step="0.5" min={0} max={100} defaultValue={o.commission_pct ?? ""} /></Field>
      <Field label="Catalogue" htmlFor={`ob-cs-${o.id}`}>
        <Select id={`ob-cs-${o.id}`} name="catalogue_status" defaultValue={o.catalogue_status}>{CATALOGUE.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}</Select>
      </Field>
      <div className="sm:col-span-2 lg:col-span-4"><SubmitButton size="sm">Save</SubmitButton></div>
    </ActionForm>
  );
}

export function CredentialForm({ c, manager }: { c: Credential; manager: boolean }) {
  return (
    <ActionForm action={updateCredential} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      <input type="hidden" name="id" value={c.id} />
      <Field label="Contact" htmlFor={`cr-contact-${c.id}`}><Input id={`cr-contact-${c.id}`} name="contact_name" defaultValue={c.contact_name} /></Field>
      <Field label="Email" htmlFor={`cr-email-${c.id}`}><Input id={`cr-email-${c.id}`} name="email" type="email" defaultValue={c.email} /></Field>
      <Field label="Phone" htmlFor={`cr-phone-${c.id}`}><Input id={`cr-phone-${c.id}`} name="phone" type="tel" defaultValue={c.phone} /></Field>
      <Field label="Map link" htmlFor={`cr-map-${c.id}`}><Input id={`cr-map-${c.id}`} name="map_link" type="url" defaultValue={c.map_link} /></Field>
      {manager && (
        <>
          <Field label="Status" htmlFor={`cr-status-${c.id}`}>
            <Select id={`cr-status-${c.id}`} name="status" defaultValue={c.status}>{PARTNER_STATUS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}</Select>
          </Field>
          <Field label={c.has_password ? "New password (leave blank to keep)" : "Password"} htmlFor={`cr-pw-${c.id}`}>
            <Input id={`cr-pw-${c.id}`} name="password" type="password" autoComplete="new-password" />
          </Field>
        </>
      )}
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

export function CatalogueUpdatedButton({ id }: { id: string }) {
  return (
    <ActionForm action={markCatalogueUpdated}>
      <input type="hidden" name="id" value={id} />
      <SubmitButton size="sm" pendingText="…">Catalogue updated</SubmitButton>
    </ActionForm>
  );
}

export function NewListForm() {
  return (
    <ActionForm action={createList} resetOnSuccess className="flex gap-2">
      <Input name="name" placeholder='e.g. "Ankith, Rohan"' required aria-label="List name" />
      <SubmitButton size="md" variant="secondary">Create list</SubmitButton>
    </ActionForm>
  );
}

export function ListMemberControls({ listId, members, options }: { listId: string; members: Opt[]; options: Opt[] }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {members.map((m) => (
        <ActionForm key={m.id} action={removeListMember}>
          <input type="hidden" name="list_id" value={listId} />
          <input type="hidden" name="user_id" value={m.id} />
          <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 py-0.5 pl-2.5 pr-1 text-xs text-slate-700">
            {m.name}
            <button className="rounded-full p-0.5 hover:bg-slate-200" aria-label={`Remove ${m.name}`}><X className="h-3 w-3" /></button>
          </span>
        </ActionForm>
      ))}
      {options.length > 0 && (
        <ActionForm action={addListMember} className="flex items-center gap-1.5">
          <input type="hidden" name="list_id" value={listId} />
          <Select name="user_id" required defaultValue="" className="h-7 w-40 text-xs" aria-label="Add person to list">
            <option value="" disabled>Add person…</option>
            {options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </Select>
          <SubmitButton size="sm" variant="ghost">Add</SubmitButton>
        </ActionForm>
      )}
    </div>
  );
}
