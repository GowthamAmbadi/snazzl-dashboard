import { randomBytes } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { buildAuthUrl, googleConfigured } from "@/lib/google/calendar";
import { getViewer, isHead } from "@/lib/viewer";

export async function GET(request: NextRequest) {
  const v = await getViewer();
  if (!v) return NextResponse.redirect(new URL("/login", request.url));
  if (!v.isSuperAdmin && !isHead(v)) return NextResponse.redirect(new URL("/meetings", request.url));
  if (!googleConfigured()) return NextResponse.redirect(new URL("/meetings?google=not_configured", request.url));
  const state = randomBytes(24).toString("base64url");
  const res = NextResponse.redirect(buildAuthUrl(state, v.profile.email));
  res.cookies.set("g_oauth_state", state, { httpOnly: true, secure: request.nextUrl.protocol === "https:", sameSite: "lax", path: "/api/google", maxAge: 600 });
  return res;
}
