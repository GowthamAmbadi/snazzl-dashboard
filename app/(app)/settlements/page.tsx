import { redirect } from "next/navigation";

/**
 * Settlements is switched off for now; everything it did lives on the Budget page.
 * Old links (approval notifications use ?status=submitted) land on the matching Budget list.
 */
export default async function SettlementsPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const { status } = await searchParams;
  const ok = ["submitted", "approved", "paid", "rejected"].includes(status ?? "");
  redirect(ok ? `/budget?view=overall&status=${status}` : "/budget");
}
