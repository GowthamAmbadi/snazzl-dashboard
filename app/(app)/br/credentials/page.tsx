import { redirect } from "next/navigation";

/** Partner access moved to Technology: /partners (Technology heads and Super Admins). */
export default function OldCredentialsPage() {
  redirect("/partners");
}
