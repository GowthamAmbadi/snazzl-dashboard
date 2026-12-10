import { redirect } from "next/navigation";

/** The Activity log page is paused for now (it will come back later). */
export default function ActivityPage() {
  redirect("/admin/users");
}
