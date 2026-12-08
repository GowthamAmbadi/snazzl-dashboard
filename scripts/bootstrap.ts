// One-time: set the company domain and invite the first Super Admin.
//   npm run bootstrap -- --email you@snazzl.in --domain snazzl.in
import { createClient } from "@supabase/supabase-js";
import { arg, loadEnv } from "./_env";

async function main() {
  const email = arg("email")?.toLowerCase();
  const domain = (arg("domain") ?? email?.split("@")[1])?.toLowerCase();
  if (!email || !domain) {
    console.error("Usage: npm run bootstrap -- --email you@company.com [--domain company.com]");
    process.exit(1);
  }
  if (!email.endsWith("@" + domain)) {
    console.error(`${email} is not on ${domain}.`);
    process.exit(1);
  }
  const { url, secret } = loadEnv();
  const db = createClient(url, secret, { auth: { persistSession: false } });

  const s = await db.from("app_settings").update({ company_domain: domain }).eq("id", 1);
  if (s.error) throw s.error;
  const { data: existing } = await db.from("profiles").select("id").eq("email", email).maybeSingle();
  if (existing) {
    const p = await db.from("profiles").update({ is_super_admin: true, active: true }).eq("id", existing.id);
    if (p.error) throw p.error;
    console.log(`${email} is now a Super Admin.`);
  } else {
    const i = await db.from("invitations").upsert({ email, make_super_admin: true, full_name: "" }, { onConflict: "email" });
    if (i.error) throw i.error;
    console.log(`Invited ${email} as Super Admin. Sign in with Google to continue setup.`);
  }
  console.log(`Sign-in is restricted to @${domain}.`);
}

main().catch((e) => { console.error(e.message ?? e); process.exit(1); });
