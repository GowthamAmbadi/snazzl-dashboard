import "server-only";
import webpush from "web-push";
import { env } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/admin";

export interface PushPayload { title: string; body: string; url: string; tag?: string }

let configured = false;
/** Push needs the VAPID key pair: public in NEXT_PUBLIC_VAPID_PUBLIC_KEY, private in VAPID_PRIVATE_KEY. */
export function pushReady(): boolean {
  if (configured) return true;
  const priv = process.env.VAPID_PRIVATE_KEY;
  if (!env.vapidPublicKey || !priv) return false;
  // The "subject" tells push services who sends; the site address avoids publishing an email.
  const subject = env.siteUrl.startsWith("https://") ? env.siteUrl : "https://pulse.snazzl.shop";
  webpush.setVapidDetails(subject, env.vapidPublicKey, priv);
  configured = true;
  return true;
}

/**
 * Sends one notification to every device of one person. Devices that no longer exist (the app
 * was removed, the phone was reset) are deleted. Uses the server key: callers must have
 * checked who the notification is for.
 */
export async function sendToUser(userId: string, payload: PushPayload): Promise<{ sent: number; removed: number }> {
  if (!pushReady()) return { sent: 0, removed: 0 };
  const admin = createAdminClient();
  const { data: subs } = await admin.from("push_subscriptions").select("id, endpoint, p256dh, auth").eq("user_id", userId);
  let sent = 0, removed = 0;
  await Promise.all((subs ?? []).map(async (s) => {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
        JSON.stringify(payload), { TTL: 60 * 60 * 24, urgency: "high" });
      sent++;
      await admin.from("push_subscriptions").update({ last_used_at: new Date().toISOString() }).eq("id", s.id);
    } catch (e) {
      const status = (e as { statusCode?: number }).statusCode;
      if (status === 404 || status === 410) {
        await admin.from("push_subscriptions").delete().eq("id", s.id);
        removed++;
      }
    }
  }));
  return { sent, removed };
}
