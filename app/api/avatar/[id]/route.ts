import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

/** A profile photo through a short-lived signed link. Runs as the signed-in user, so only
 *  active members of the company can see photos. The browser caches the redirect briefly;
 *  a new upload changes the ?v= number, so the new photo shows straight away. */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) return new NextResponse("Not found", { status: 404 });
  const supabase = await createClient();
  const { data, error } = await supabase.storage.from("avatars").createSignedUrl(`${id}/avatar`, 3600);
  if (error || !data) return new NextResponse("Not found", { status: 404 });
  const res = NextResponse.redirect(data.signedUrl);
  res.headers.set("Cache-Control", "private, max-age=3000");
  return res;
}
