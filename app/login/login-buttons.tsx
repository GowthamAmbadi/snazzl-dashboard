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
    <Button onClick={signIn} disabled={busy} size="lg" className="w-full">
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
    router.replace(next && next.startsWith("/") ? next : "/");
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
