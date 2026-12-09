import { LogoMark } from "@/components/brand/logo";
import { redirect } from "next/navigation";
import { getViewer } from "@/lib/viewer";
import { env } from "@/lib/env";
import { GoogleButton, DevLoginForm } from "./login-buttons";

export const metadata = { title: "Sign in" };

const ERRORS: Record<string, string> = {
  not_invited: "This account can't sign in to Snazzl. Use your company Google account, and ask your admin to invite you if you haven't been invited yet.",
  inactive: "Your access has been turned off. Contact your admin if this is a mistake.",
  auth: "Sign-in didn't complete. Please try again.",
};

/** The sample's minimal sign-in: wordmark, one sentence, one button. */
export default async function LoginPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const configured = Boolean(env.supabaseUrl && env.supabaseKey);
  if (configured && !sp.error) {
    const viewer = await getViewer();
    if (viewer?.profile.active) redirect(sp.next && sp.next.startsWith("/") ? sp.next : "/");
  }
  const error = sp.error ? ERRORS[sp.error] ?? decodeURIComponent(sp.error_description ?? sp.error) : null;

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
      <div className="w-full max-w-sm rounded-xl border border-slate-200 bg-white px-9 py-12 text-center">
        <LogoMark className="mx-auto h-20 text-slate-900" />
        <p className="mt-3 text-2xl font-semibold tracking-tight text-slate-900">Snazzl.</p>
        <h1 className="mt-4 text-lg font-semibold text-slate-900">Sign in to your workspace</h1>
        {error && <p role="alert" className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-left text-sm text-red-700">{error}</p>}
        {!configured ? (
          <p className="mt-6 rounded-lg bg-amber-50 px-3 py-2 text-left text-sm text-amber-800">
            Supabase isn&apos;t configured yet. Copy <code>.env.example</code> to <code>.env.local</code> and fill in the values.
          </p>
        ) : (
          <div className="mt-5 space-y-4 text-left">
            <GoogleButton next={sp.next} />
            {env.devLogin && <DevLoginForm next={sp.next} />}
          </div>
        )}
        <p className="mt-4 text-[13px] text-slate-500">Invite only. Use your {env.companyDomain ? <span className="font-medium text-slate-700">@{env.companyDomain}</span> : "company"} email.</p>
      </div>
    </main>
  );
}
