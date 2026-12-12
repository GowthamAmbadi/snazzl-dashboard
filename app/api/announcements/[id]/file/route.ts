import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

/**
 * An announcement's attachment (at most 3 MB), served through this site rather than a link to
 * storage, so it opens even where an internet provider blocks the storage address. Both lookups
 * run as the signed-in user: only people the announcement is for can open it.
 */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) return new NextResponse("Not found", { status: 404 });
  const supabase = await createClient();
  const { data: a } = await supabase.from("announcements").select("attachment_path, attachment_name, attachment_type").eq("id", id).maybeSingle();
  if (!a?.attachment_path) return new NextResponse("Not found", { status: 404 });
  const { data, error } = await supabase.storage.from("announcements").download(a.attachment_path);
  if (error || !data) return new NextResponse("Not found", { status: 404 });
  const name = (a.attachment_name || "attachment").replace(/["\r\n]/g, "");
  return new NextResponse(data.stream(), {
    headers: {
      "content-type": a.attachment_type || "application/octet-stream",
      "content-disposition": `inline; filename="${name.replace(/[^\x20-\x7e]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(name)}`,
      "cache-control": "private, max-age=300",
      "x-content-type-options": "nosniff",
    },
  });
}
