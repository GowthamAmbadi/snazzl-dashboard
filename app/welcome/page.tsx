import { redirect } from "next/navigation";
import { LogoMark } from "@/components/brand/logo";
import { ProfileForm } from "@/components/profile/profile-form";
import { ownProfileForm } from "@/lib/profile-data";
import { getViewer } from "@/lib/viewer";

export const metadata = { title: "Set up your profile" };

/** First sign-in: everyone fills in their profile once before entering the app. */
export default async function WelcomePage() {
  const v = await getViewer();
  if (!v) redirect("/login");
  if (!v.profile.active) redirect("/login?error=inactive");
  if (v.profile.profile_completed_at) redirect("/");
  const { values, dobMin, dobMax } = await ownProfileForm(v);
  const first = (v.profile.full_name || "").split(" ")[0];

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-10 sm:py-16">
      <div className="mx-auto w-full max-w-2xl">
        <div className="mb-6 flex items-center justify-between">
          <span className="flex items-center gap-2 text-xl font-semibold tracking-tight text-slate-900"><LogoMark bold className="h-8" />Snazzl.</span>
          <form action="/auth/signout" method="post"><button className="text-[13px] text-slate-500 hover:text-slate-900">Sign out</button></form>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white px-6 py-8 sm:px-9">
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Welcome{first ? `, ${first}` : ""} 👋</h1>
          <p className="mb-7 mt-1 text-[13px] text-slate-500">Set up your profile so your team knows who you are. It takes a minute, and you can change it any time.</p>
          <ProfileForm values={values} dobMin={dobMin} dobMax={dobMax} welcome />
        </div>
      </div>
    </main>
  );
}
