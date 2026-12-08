import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

/** Opens a receipt through a 60-second signed link. Both lookups run as the signed-in user,
 *  so database and Storage rules decide whether they may see it. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: e } = await supabase.from("expenses").select("receipt_path").eq("id", id).maybeSingle();
  if (!e?.receipt_path) return new NextResponse("Receipt not found", { status: 404 });
  const { data, error } = await supabase.storage.from("receipts").createSignedUrl(e.receipt_path, 60);
  if (error || !data) return new NextResponse("Receipt not found", { status: 404 });
  return NextResponse.redirect(data.signedUrl);
}
