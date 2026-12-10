import { redirect } from "next/navigation";

/** The Team tab is gone: each brand has one owner, and the Overview shows every team member. */
export default function OldTeamPage() {
  redirect("/br");
}
