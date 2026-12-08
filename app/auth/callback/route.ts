import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

export async function GET(request: NextRequest) {
  const url = request.nextUrl;
  const code = url.searchParams.get("code");
  const next = url.searchParams.get("next");
  const safeNext = next && next.startsWith("/") && !next.startsWith("//") ? next : "/my-day";

  // Errors from Supabase (e.g. the invite-only hook refusing the account).
  const err = url.searchParams.get("error_description") ?? url.searchParams.get("error");
  if (err) {
    // "Database error saving new user" comes from the invite-only backstop in the database.
    const code = /invited|company|database error saving new user/i.test(err) ? "not_invited" : "auth";
    const dest = new URL(`/login?error=${code}`, url.origin);
    if (code === "auth") dest.searchParams.set("error_description", err);
    return NextResponse.redirect(dest);
  }

  if (code) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(new URL(safeNext, url.origin));
  }
  return NextResponse.redirect(new URL("/login?error=auth", url.origin));
}
