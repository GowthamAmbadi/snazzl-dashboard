// Public configuration. Secrets are never read here.
export const env = {
  supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL ?? "",
  supabaseKey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "",
  siteUrl: process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000",
  companyDomain: process.env.NEXT_PUBLIC_COMPANY_DOMAIN ?? "",
  devLogin: process.env.NEXT_PUBLIC_ENABLE_DEV_LOGIN === "true",
  /** Public half of the push (VAPID) key pair; the private half stays on the server. */
  vapidPublicKey: process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? "",
};

export function assertSupabaseEnv() {
  if (!env.supabaseUrl || !env.supabaseKey) {
    throw new Error(
      "Supabase is not configured. Copy .env.example to .env.local and set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY.",
    );
  }
}
