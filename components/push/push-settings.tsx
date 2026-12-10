"use client";
import { useEffect, useState, useTransition } from "react";
import { BellRing, Share, SquarePlus } from "lucide-react";
import { removePushSubscription, savePushSubscription, sendTestPush } from "@/app/(app)/profile/push-actions";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";

type State = "loading" | "unsupported" | "ios-install" | "blocked" | "off" | "on";

function urlBase64ToUint8Array(base64: string) {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}

const isIos = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const isStandalone = () => window.matchMedia("(display-mode: standalone)").matches || (navigator as unknown as { standalone?: boolean }).standalone === true;

async function registration() {
  return navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
}

/** Registers the service worker on every page, so the installed app stays up to date. */
export function ServiceWorkerRegister() {
  useEffect(() => {
    if ("serviceWorker" in navigator) registration().catch(() => {});
  }, []);
  return null;
}

/**
 * Phone notifications for this device: turn on / off and send a test. On an iPhone, Apple
 * allows notifications only after Snazzl. is added to the home screen, so we explain how.
 * `compact`: the small card on My day, hidden once notifications are on.
 */
export function PushSettings({ vapidPublicKey, compact = false }: { vapidPublicKey: string; compact?: boolean }) {
  const [state, setState] = useState<State>("loading");
  const [message, setMessage] = useState<{ tone: "ok" | "err"; text: string } | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    (async () => {
      const supported = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
      if (!supported) return setState(isIos() && !isStandalone() ? "ios-install" : "unsupported");
      if (isIos() && !isStandalone()) return setState("ios-install");
      if (Notification.permission === "denied") return setState("blocked");
      const reg = await registration();
      const sub = await reg.pushManager.getSubscription();
      if (sub) {
        // Keep the server's copy fresh (it may have been removed, e.g. after a reinstall).
        await savePushSubscription(sub.toJSON());
        setState("on");
      } else setState("off");
    })().catch(() => setState("unsupported"));
  }, []);

  const turnOn = () => start(async () => {
    setMessage(null);
    if (!vapidPublicKey) return setMessage({ tone: "err", text: "Phone notifications aren't set up on the server yet." });
    const permission = await Notification.requestPermission();
    if (permission !== "granted") { setState(permission === "denied" ? "blocked" : "off"); return; }
    try {
      const reg = await registration();
      await navigator.serviceWorker.ready;
      const sub = (await reg.pushManager.getSubscription())
        ?? await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(vapidPublicKey) });
      const r = await savePushSubscription(sub.toJSON());
      if (r.error) return setMessage({ tone: "err", text: r.error });
      setState("on");
      setMessage({ tone: "ok", text: "Notifications are on for this device." });
    } catch {
      setMessage({ tone: "err", text: "This device couldn't turn notifications on. Try again, or use Chrome." });
    }
  });

  const turnOff = () => start(async () => {
    setMessage(null);
    const reg = await navigator.serviceWorker.getRegistration("/");
    const sub = await reg?.pushManager.getSubscription();
    if (sub) { await removePushSubscription(sub.endpoint); await sub.unsubscribe(); }
    setState("off");
    setMessage({ tone: "ok", text: "Notifications are off for this device." });
  });

  const test = () => start(async () => {
    const r = await sendTestPush();
    setMessage(r.error ? { tone: "err", text: r.error } : { tone: "ok", text: "Sent. It should appear in a few seconds." });
  });

  if (state === "loading" || state === "unsupported" || (compact && (state === "on" || state === "blocked"))) return null;

  return (
    <div className={cn("rounded-xl border border-slate-200 bg-white p-5", compact && "mb-[18px] border-accent-200 bg-accent-50/40")}>
      <div className="flex flex-wrap items-start gap-4">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-accent-100 text-accent-700"><BellRing className="h-5 w-5" /></span>
        <div className="min-w-0 flex-1">
          <p className="text-[15px] font-semibold text-slate-900">Phone notifications</p>
          {state === "ios-install" ? (
            <div className="mt-1 text-sm text-slate-600">
              <p>On iPhone, first add Snazzl. to your home screen:</p>
              <ol className="mt-1.5 space-y-1">
                <li className="flex items-center gap-1.5">1. Tap <Share className="inline h-4 w-4" aria-label="Share" /> <b>Share</b> in Safari</li>
                <li className="flex items-center gap-1.5">2. Tap <SquarePlus className="inline h-4 w-4" aria-hidden /> <b>Add to Home Screen</b></li>
                <li>3. Open Snazzl. from the home screen and turn notifications on here.</li>
              </ol>
            </div>
          ) : state === "blocked" ? (
            <p className="mt-1 text-sm text-slate-600">Notifications are blocked for Snazzl. on this device. Allow them in your browser or phone settings (Site settings → Notifications), then come back.</p>
          ) : state === "on" ? (
            <p className="mt-1 text-sm text-slate-600">On for this device. New tasks, approvals, payments, follow-ups and alerts pop up here even when Snazzl. is closed.</p>
          ) : (
            <p className="mt-1 text-sm text-slate-600">Get new tasks, approvals, payments and alerts on this device, even when Snazzl. is closed.</p>
          )}
          {message && <p role="status" className={cn("mt-2 text-[13px]", message.tone === "ok" ? "text-emerald-700" : "text-red-600")}>{message.text}</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          {state === "off" && <Button onClick={turnOn} disabled={pending}>{pending ? "Turning on…" : "Turn on"}</Button>}
          {state === "on" && <>
            <Button variant="secondary" onClick={test} disabled={pending}>Send test</Button>
            <Button variant="ghost" onClick={turnOff} disabled={pending}>Turn off</Button>
          </>}
        </div>
      </div>
    </div>
  );
}
