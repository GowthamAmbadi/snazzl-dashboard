"use server";
import { headers } from "next/headers";
import { z } from "zod";
import { friendlyError } from "@/lib/actions";
import { pushReady, sendToUser } from "@/lib/push";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

const subSchema = z.object({
  endpoint: z.url().startsWith("https://"),
  keys: z.object({ p256dh: z.string().min(10).max(200), auth: z.string().min(10).max(100) }),
});

async function me() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  return { supabase, uid: data?.claims?.sub as string | undefined };
}

/** Saves this device for the signed-in person (phone notifications on). */
export async function savePushSubscription(sub: unknown): Promise<{ ok?: boolean; error?: string }> {
  const p = subSchema.safeParse(sub);
  if (!p.success) return { error: "This device sent an unexpected subscription." };
  const { supabase, uid } = await me();
  if (!uid) return { error: "Your session has ended. Please sign in again." };
  // A shared device may have been registered by someone else earlier: it now belongs to whoever
  // holds the subscription (only the browser has it), so the old row is replaced.
  const admin = createAdminClient();
  await admin.from("push_subscriptions").delete().eq("endpoint", p.data.endpoint).neq("user_id", uid);
  const ua = ((await headers()).get("user-agent") ?? "").slice(0, 300);
  const { error } = await supabase.from("push_subscriptions").upsert(
    { endpoint: p.data.endpoint, p256dh: p.data.keys.p256dh, auth: p.data.keys.auth, user_agent: ua, user_id: uid },
    { onConflict: "endpoint" });
  if (error) return { error: friendlyError(error) };
  return { ok: true };
}

/** Removes this device (phone notifications off). */
export async function removePushSubscription(endpoint: string): Promise<{ ok?: boolean; error?: string }> {
  const { supabase, uid } = await me();
  if (!uid) return { error: "Your session has ended. Please sign in again." };
  const { error } = await supabase.from("push_subscriptions").delete().eq("endpoint", endpoint);
  if (error) return { error: friendlyError(error) };
  return { ok: true };
}

/** Sends a test notification to all of the signed-in person's devices. */
export async function sendTestPush(): Promise<{ ok?: boolean; error?: string; sent?: number }> {
  const { uid } = await me();
  if (!uid) return { error: "Your session has ended. Please sign in again." };
  if (!pushReady()) return { error: "Phone notifications aren't set up on the server yet." };
  const r = await sendToUser(uid, { title: "Snazzl. notifications are on 🎉", body: "This is how alerts will look on this device.", url: "/my-day", tag: "test" });
  if (!r.sent) return { error: "No device received it. Turn notifications on for this device first." };
  return { ok: true, sent: r.sent };
}
