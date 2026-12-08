import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { assertSupabaseEnv, env } from "@/lib/env";

/** Supabase client acting as the signed-in user. Every query is subject to RLS. */
export async function createClient() {
  const cookieStore = await cookies(); // first: marks the route as per-request (never prerendered)
  assertSupabaseEnv();
  return createServerClient(env.supabaseUrl, env.supabaseKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
        } catch {
          // Called from a Server Component: the proxy refreshes the session instead.
        }
      },
    },
  });
}
