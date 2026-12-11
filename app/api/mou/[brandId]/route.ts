import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

/** Opens a brand's MOU through a 60-second signed link. Both lookups run as the signed-in
 *  user, so the database and Storage rules decide whether they may see it. */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ brandId: string }> }) {
  const { brandId } = await params;
  if (!/^[0-9a-f-]{36}$/.test(brandId)) return new NextResponse("MOU not found", { status: 404 });
  const supabase = await createClient();
  const { data: o } = await supabase.from("onboarded_brands").select("mou_path").eq("brand_id", brandId).maybeSingle();
  if (!o?.mou_path) return new NextResponse("MOU not found", { status: 404 });
  const { data, error } = await supabase.storage.from("mou").createSignedUrl(o.mou_path, 60);
  if (error || !data) return new NextResponse("MOU not found", { status: 404 });
  const res = NextResponse.redirect(data.signedUrl);
  res.headers.set("Cache-Control", "no-store");
  return res;
}
