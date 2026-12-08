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

export default async function LoginPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const configured = Boolean(env.supabaseUrl && env.supabaseKey);
  if (configured && !sp.error) {
    const viewer = await getViewer();
    if (viewer?.profile.active) redirect(sp.next && sp.next.startsWith("/") ? sp.next : "/my-day");
  }
  const error = sp.error ? ERRORS[sp.error] ?? decodeURIComponent(sp.error_description ?? sp.error) : null;

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
      <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
        <div className="mb-6 flex items-center gap-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent-600 font-bold text-white">S</span>
          <span className="text-lg font-semibold tracking-tight">Snazzl</span>
        </div>
        <h1 className="text-lg font-semibold text-slate-900">Sign in</h1>
        <p className="mt-1 text-sm text-slate-500">
          Use your {env.companyDomain ? <strong className="font-medium text-slate-700">@{env.companyDomain}</strong> : "company"} Google account. Access is by invitation.
        </p>
        {error && <p role="alert" className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        {!configured ? (
          <p className="mt-6 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
            Supabase isn&apos;t configured yet. Copy <code>.env.example</code> to <code>.env.local</code> and fill in the values.
          </p>
        ) : (
          <div className="mt-6 space-y-4">
            <GoogleButton next={sp.next} />
            {env.devLogin && <DevLoginForm next={sp.next} />}
          </div>
        )}
      </div>
    </main>
  );
}
