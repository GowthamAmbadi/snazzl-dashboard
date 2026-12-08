import { redirect } from "next/navigation";
import { isHead, requireViewer } from "@/lib/viewer";

export default async function Home() {
  const v = await requireViewer();
  if (v.isSuperAdmin && !v.setupComplete) redirect("/setup");
  redirect(v.isSuperAdmin || isHead(v) ? "/overview" : "/my-day");
}
