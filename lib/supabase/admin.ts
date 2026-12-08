import "server-only";
import { createClient } from "@supabase/supabase-js";
import { env } from "@/lib/env";

/**
 * Server-key client. Bypasses RLS, so use it ONLY for the few server tasks that need it
 * (storing and reading encrypted Google tokens) and never with user-supplied ids
 * that have not been checked against the signed-in user.
 */
export function createAdminClient() {
  const secret = process.env.SUPABASE_SECRET_KEY;
  if (!env.supabaseUrl || !secret) throw new Error("SUPABASE_SECRET_KEY is not set on the server.");
  return createClient(env.supabaseUrl, secret, { auth: { persistSession: false, autoRefreshToken: false } });
}
