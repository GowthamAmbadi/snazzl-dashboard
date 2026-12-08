import { redirect } from "next/navigation";
import { requireViewer } from "@/lib/viewer";

export default async function Home() {
  const v = await requireViewer();
  if (v.isSuperAdmin && !v.setupComplete) redirect("/setup");
  redirect("/my-day");
}
