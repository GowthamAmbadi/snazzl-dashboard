"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { env } from "@/lib/env";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/field";

export function GoogleButton({ next }: { next?: string }) {
  const [busy, setBusy] = useState(false);
  async function signIn() {
    setBusy(true);
    const redirectTo = new URL("/auth/callback", window.location.origin);
    if (next) redirectTo.searchParams.set("next", next);
    await createClient().auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: redirectTo.toString(),
        queryParams: { prompt: "select_account", ...(env.companyDomain ? { hd: env.companyDomain } : {}) },
      },
    });
  }
  return (
    <Button onClick={signIn} disabled={busy} variant="secondary" className="h-10 w-full">
      <svg viewBox="0 0 24 24" className="h-4 w-4" aria-hidden>
        <path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.4h6.5a5.6 5.6 0 0 1-2.4 3.6v3h3.9c2.3-2.1 3.5-5.2 3.5-8.7z" />
        <path fill="#34A853" d="M12 24c3.2 0 6-1.1 8-2.9l-3.9-3c-1.1.7-2.5 1.2-4.1 1.2-3.1 0-5.8-2.1-6.7-5H1.3v3.1A12 12 0 0 0 12 24z" />
        <path fill="#FBBC05" d="M5.3 14.3a7.2 7.2 0 0 1 0-4.6V6.6h-4a12 12 0 0 0 0 10.8l4-3.1z" />
        <path fill="#EA4335" d="M12 4.8c1.8 0 3.3.6 4.6 1.8l3.4-3.4A12 12 0 0 0 1.3 6.6l4 3.1c.9-2.9 3.6-4.9 6.7-4.9z" />
      </svg>
      {busy ? "Redirecting…" : "Continue with Google"}
    </Button>
  );
}

/** Local development only (NEXT_PUBLIC_ENABLE_DEV_LOGIN=true) for seeded demo users. */
export function DevLoginForm({ next }: { next?: string }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const { error } = await createClient().auth.signInWithPassword({
      email: String(f.get("email")), password: String(f.get("password")),
    });
    if (error) return setError(error.message);
    router.replace(next && next.startsWith("/") ? next : "/my-day");
    router.refresh();
  }
  return (
    <form onSubmit={onSubmit} className="space-y-2 border-t border-dashed border-slate-200 pt-4">
      <p className="text-xs font-medium uppercase tracking-wide text-amber-700">Local demo sign-in</p>
      <Input name="email" type="email" placeholder="demo user email" required />
      <Input name="password" type="password" placeholder="password" required />
      {error && <p className="text-sm text-red-600">{error}</p>}
      <Button type="submit" variant="secondary" className="w-full">Sign in</Button>
    </form>
  );
}
