import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { sendToUser } from "@/lib/push";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Called by the database (pg_net) right after a notification is created. Protected by a shared
 * secret (PUSH_WEBHOOK_SECRET here, "push_webhook_secret" in Supabase Vault); it only ever sends
 * an existing notification to the person it belongs to.
 */
export async function POST(request: NextRequest) {
  const expected = process.env.PUSH_WEBHOOK_SECRET ?? "";
  const given = request.headers.get("x-push-secret") ?? "";
  const ok = expected.length >= 32 && given.length === expected.length && timingSafeEqual(Buffer.from(given), Buffer.from(expected));
  if (!ok) return new NextResponse("Not allowed", { status: 401 });

  const body = (await request.json().catch(() => null)) as { notification_id?: string } | null;
  const id = body?.notification_id ?? "";
  if (!/^[0-9a-f-]{36}$/.test(id)) return new NextResponse("Bad request", { status: 400 });

  const admin = createAdminClient();
  const { data: n } = await admin.from("notifications").select("id, user_id, title, body, link").eq("id", id).maybeSingle();
  if (!n) return new NextResponse("Not found", { status: 404 });
  const r = await sendToUser(n.user_id, {
    title: n.title, body: n.body ?? "", url: n.link && n.link.startsWith("/") ? n.link : "/notifications", tag: n.id,
  });
  return NextResponse.json(r);
}
