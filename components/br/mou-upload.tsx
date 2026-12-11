"use client";
import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { FileText, Upload } from "lucide-react";
import { removeMou, saveMou } from "@/app/(app)/br/actions";
import { useToast } from "@/components/ui/toast";
import { cn } from "@/components/ui/cn";
import { createClient } from "@/lib/supabase/client";
import { MOU_MAX_BYTES, MOU_TYPES } from "@/lib/br";

const ACCEPT = ".pdf,.doc,.docx,.jpg,.jpeg,.png,.webp,.heic";
const EXT_TYPE: Record<string, string> = {
  pdf: "application/pdf", doc: "application/msword", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", heic: "image/heic",
};

/**
 * The brand's MOU: open it, upload one, replace or remove it. The file goes straight from the
 * browser to private storage (so large scans aren't limited by the app server), then the
 * brand's record is updated. Storage and the database both check who may do this.
 */
export function MouUpload({ brandId, name, compact }: { brandId: string; name: string | null; compact?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<"" | "upload" | "remove">("");
  const [error, setError] = useState("");
  const [, startTransition] = useTransition();
  const router = useRouter();
  const toast = useToast();

  async function upload(file: File) {
    setError("");
    const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
    const type = file.type || EXT_TYPE[ext] || "";
    if (!MOU_TYPES.includes(type)) return setError("The MOU must be a PDF, Word document or photo.");
    if (file.size > MOU_MAX_BYTES) return setError("The MOU is larger than 20 MB.");
    setBusy("upload");
    const safe = file.name.replace(/[^A-Za-z0-9._-]+/g, "_").slice(-80) || "mou";
    const path = `${brandId}/${Date.now()}-${safe}`;
    const supabase = createClient();
    const up = await supabase.storage.from("mou").upload(path, file, { contentType: type, upsert: false });
    if (up.error) { setBusy(""); return setError(`Upload failed: ${up.error.message}`); }
    const r = await saveMou(brandId, path, file.name);
    if (r.error) {
      await supabase.storage.from("mou").remove([path]);
      setBusy("");
      return setError(r.error);
    }
    setBusy("");
    toast?.(name ? "MOU replaced." : "MOU uploaded.");
    startTransition(() => router.refresh());
  }

  async function remove() {
    if (!confirm("Remove this MOU? The file is deleted.")) return;
    setError("");
    setBusy("remove");
    const r = await removeMou(brandId);
    setBusy("");
    if (r.error) return setError(r.error);
    toast?.("MOU removed.");
    startTransition(() => router.refresh());
  }

  return (
    <div className={cn("flex flex-wrap items-center gap-x-3 gap-y-1", compact ? "text-[13px]" : "text-sm")}>
      <input ref={input} type="file" accept={ACCEPT} className="hidden" aria-label="MOU file"
        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void upload(f); }} />
      {name ? (
        <a href={`/api/mou/${brandId}`} target="_blank" rel="noopener noreferrer" className="inline-flex min-w-0 items-center gap-1.5 font-medium text-accent-700 hover:underline">
          <FileText className="h-4 w-4 shrink-0" /><span className="max-w-56 truncate">MOU: {name}</span>
        </a>
      ) : <span className="text-amber-700">No MOU uploaded</span>}
      <button type="button" disabled={!!busy} onClick={() => input.current?.click()}
        className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-medium text-accent-700 hover:bg-accent-50 disabled:opacity-50">
        <Upload className="h-3.5 w-3.5" />{busy === "upload" ? "Uploading…" : name ? "Replace" : "Upload MOU"}
      </button>
      {name && (
        <button type="button" disabled={!!busy} onClick={() => void remove()} className="text-slate-500 hover:text-red-600 disabled:opacity-50">
          {busy === "remove" ? "Removing…" : "Remove"}
        </button>
      )}
      {error && <p role="alert" className="basis-full text-xs text-red-700">{error}</p>}
    </div>
  );
}
