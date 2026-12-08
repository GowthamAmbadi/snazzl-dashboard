import { NextResponse, type NextRequest } from "next/server";
import { exchangeCode, storeConnection } from "@/lib/google/calendar";
import { getViewer } from "@/lib/viewer";

export async function GET(request: NextRequest) {
  const url = request.nextUrl;
  const back = (q: string) => {
    const res = NextResponse.redirect(new URL(`/meetings?google=${q}`, url.origin));
    res.cookies.delete({ name: "g_oauth_state", path: "/api/google" });
    return res;
  };
  const v = await getViewer();
  if (!v) return NextResponse.redirect(new URL("/login", url.origin));
  if (url.searchParams.get("error")) return back("cancelled");
  const state = url.searchParams.get("state");
  const code = url.searchParams.get("code");
  if (!state || !code || state !== request.cookies.get("g_oauth_state")?.value) return back("failed");

  try {
    const { refreshToken, email, scope } = await exchangeCode(code);
    // The calendar must be the user's own Snazzl account, so invitations come from them.
    if (email !== v.profile.email.toLowerCase()) return back("wrong_account");
    if (!refreshToken) return back("failed");
    if (!scope.includes("calendar.events")) return back("no_permission");
    await storeConnection(v.id, email, refreshToken, scope);
    return back("connected");
  } catch {
    return back("failed");
  }
}
