"use client";
import { useRef, useState } from "react";
import { Camera } from "lucide-react";
import { removePhoto, saveProfile } from "@/app/(app)/profile/actions";
import { ActionForm, SubmitButton } from "@/components/ui/action-form";
import { Field, Input, Textarea } from "@/components/ui/field";
import { initials } from "@/lib/format";
import { AVATAR_TYPES, BIO_MAX } from "@/lib/profile";
import { DateField } from "@/components/ui/date-field";

export interface ProfileFormValues {
  full_name: string;
  job_title: string;
  work_phone: string;
  bio: string;
  date_of_birth: string;
  email: string;
  department: string;
  avatar_url: string | null;
}

/** Crops the picked image to a centred square and shrinks it to 512px JPEG (≈50–150 KB). */
async function squareJpeg(file: File): Promise<File> {
  const bmp = await createImageBitmap(file);
  const side = Math.min(bmp.width, bmp.height);
  const out = 512;
  const canvas = document.createElement("canvas");
  canvas.width = out; canvas.height = out;
  const ctx = canvas.getContext("2d")!;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, out, out);
  bmp.close();
  const blob = await new Promise<Blob>((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error("encode"))), "image/jpeg", 0.88));
  return new File([blob], "avatar.jpg", { type: "image/jpeg" });
}

export function ProfileForm({ values, dobMin, dobMax, welcome = false }: { values: ProfileFormValues; dobMin: string; dobMax: string; welcome?: boolean }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string | null>(values.avatar_url);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [bio, setBio] = useState(values.bio ?? "");
  const [name, setName] = useState(values.full_name ?? "");

  async function onPick(e: React.ChangeEvent<HTMLInputElement>) {
    const input = e.currentTarget;
    const f = input.files?.[0];
    setPhotoError(null);
    if (!f) return;
    if (!AVATAR_TYPES.includes(f.type) && !/\.(jpe?g|png|webp)$/i.test(f.name)) {
      setPhotoError("Choose a JPG, PNG or WebP image."); input.value = ""; return;
    }
    try {
      const small = await squareJpeg(f);
      const dt = new DataTransfer(); dt.items.add(small); input.files = dt.files;
      setPreview(URL.createObjectURL(small));
    } catch {
      setPhotoError("That image couldn't be read. Try another photo."); input.value = "";
    }
  }

  return (
    <div>
      <ActionForm action={saveProfile} className="space-y-5">
        {welcome && <input type="hidden" name="welcome" value="true" />}
        <div className="flex items-center gap-5">
          <button type="button" onClick={() => fileRef.current?.click()} aria-label="Choose a profile photo"
            className="group relative h-24 w-24 shrink-0 overflow-hidden rounded-full border border-slate-200 bg-accent-50">
            {preview
              // eslint-disable-next-line @next/next/no-img-element
              ? <img src={preview} alt="" referrerPolicy="no-referrer" className="h-full w-full object-cover" />
              : <span className="flex h-full w-full items-center justify-center text-2xl font-semibold text-accent-700">{initials(name || values.email)}</span>}
            <span className="absolute inset-0 flex items-center justify-center bg-slate-900/45 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
              <Camera className="h-6 w-6 text-white" />
            </span>
          </button>
          <div className="min-w-0 text-sm">
            <p className="font-medium text-slate-900">Profile photo</p>
            <p className="mt-0.5 text-[13px] text-slate-500">A clear photo of your face. JPG, PNG or WebP; it&apos;s cropped to a square.</p>
            <button type="button" onClick={() => fileRef.current?.click()} className="mt-2 text-[13px] font-medium text-accent-700 hover:underline">
              {preview ? "Change photo" : "Upload photo"}
            </button>
            {photoError && <p role="alert" className="mt-1 text-[13px] text-red-600">{photoError}</p>}
          </div>
          <input ref={fileRef} type="file" name="photo" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={onPick} />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Full name" htmlFor="pf-name">
            <Input id="pf-name" name="full_name" required maxLength={120} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <Field label="Job title" htmlFor="pf-title">
            <Input id="pf-title" name="job_title" required maxLength={80} placeholder="e.g. BR Executive" defaultValue={values.job_title} autoComplete="organization-title" />
          </Field>
          <Field label="Department" htmlFor="pf-dept" hint="Set by your admin.">
            <Input id="pf-dept" value={values.department} readOnly disabled className="bg-slate-50 text-slate-500" />
          </Field>
          <Field label="Email" htmlFor="pf-email" hint="Your company sign-in email.">
            <Input id="pf-email" value={values.email} readOnly disabled className="bg-slate-50 text-slate-500" />
          </Field>
          <Field label="Work phone" htmlFor="pf-phone">
            <Input id="pf-phone" name="work_phone" type="tel" required maxLength={20} placeholder="+91 98765 43210" defaultValue={values.work_phone} autoComplete="tel" />
          </Field>
          <Field label="Date of birth" htmlFor="pf-dob" hint="Only you, your head and the Super Admin can see it.">
            <DateField id="pf-dob" name="date_of_birth" required value={values.date_of_birth} min={dobMin} max={dobMax} label="Date of birth" />
          </Field>
        </div>

        <Field label="Bio" htmlFor="pf-bio" hint={<span className="flex justify-between"><span>A line or two about you. Optional.</span><span className="tabular-nums">{bio.length}/{BIO_MAX}</span></span>}>
          <Textarea id="pf-bio" name="bio" rows={3} maxLength={BIO_MAX} value={bio} onChange={(e) => setBio(e.target.value)} placeholder="What you work on, what you enjoy…" />
        </Field>

        <div className="flex items-center gap-3 pt-1">
          <SubmitButton size="lg" pendingText="Saving…">{welcome ? "Save and continue" : "Save profile"}</SubmitButton>
        </div>
      </ActionForm>
      {!welcome && values.avatar_url && preview === values.avatar_url && (
        <ActionForm action={removePhoto} className="mt-3">
          <SubmitButton variant="ghost" size="sm" pendingText="Removing…">Remove photo</SubmitButton>
        </ActionForm>
      )}
    </div>
  );
}
