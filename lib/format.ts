// Formatting for India: INR with lakh/crore, dates in Asia/Kolkata.
export const TIME_ZONE = "Asia/Kolkata";

const inrFull = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });

/** ₹45,000 below one lakh; ₹12.5 L from one lakh; ₹1.2 Cr from one crore. */
export function formatINR(amount: number | string | null | undefined): string {
  const n = Number(amount ?? 0);
  const abs = Math.abs(n);
  const sign = n < 0 ? "-" : "";
  if (abs >= 1e7) return `${sign}₹${trim(abs / 1e7)} Cr`;
  if (abs >= 1e5) return `${sign}₹${trim(abs / 1e5)} L`;
  return inrFull.format(n);
}

function trim(v: number) {
  return v.toFixed(v >= 100 ? 0 : v >= 10 ? 1 : 2).replace(/\.?0+$/, "");
}

/** Today's date (YYYY-MM-DD) in India. */
export function todayIST(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE }).format(now);
}

/** Adds days to a YYYY-MM-DD date. */
export function addDays(date: string, days: number): string {
  const d = new Date(date + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Monday of the week containing the given YYYY-MM-DD date (weeks run Monday to Sunday). */
export function weekStart(date: string): string {
  const d = new Date(date + "T00:00:00Z");
  const dow = (d.getUTCDay() + 6) % 7; // Monday = 0
  return addDays(date, -dow);
}

const dateFmt = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const dateShortFmt = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });
const dateTimeFmt = new Intl.DateTimeFormat("en-IN", {
  day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: TIME_ZONE,
});

/** Formats a YYYY-MM-DD business date, e.g. "8 Dec 2026" (or "8 Dec" within this year). */
export function formatDate(date: string | null | undefined, opts: { short?: boolean } = {}): string {
  if (!date) return "";
  const d = new Date(date.slice(0, 10) + "T00:00:00Z");
  if (opts.short || date.slice(0, 4) === todayIST().slice(0, 4)) return dateShortFmt.format(d);
  return dateFmt.format(d);
}

/** Formats a timestamp in IST, e.g. "8 Dec, 3:05 pm". */
export function formatDateTime(ts: string | null | undefined): string {
  return ts ? dateTimeFmt.format(new Date(ts)) : "";
}

/** "2 days ago", "just now". */
export function timeAgo(ts: string, now: Date = new Date()): string {
  const s = Math.round((now.getTime() - new Date(ts).getTime()) / 1000);
  if (s < 60) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const days = Math.round(h / 24);
  if (days < 30) return `${days} day${days === 1 ? "" : "s"} ago`;
  return formatDateTime(ts);
}

/** Relative due label for a YYYY-MM-DD date. */
export function dueLabel(due: string | null, today: string = todayIST()): { text: string; tone: "overdue" | "soon" | "normal" } {
  if (!due) return { text: "No due date", tone: "normal" };
  const diff = Math.round((Date.parse(due) - Date.parse(today)) / 86_400_000);
  if (diff < 0) return { text: `${-diff} day${diff === -1 ? "" : "s"} overdue`, tone: "overdue" };
  if (diff === 0) return { text: "Due today", tone: "soon" };
  if (diff === 1) return { text: "Due tomorrow", tone: "soon" };
  if (diff <= 7) return { text: `Due in ${diff} days`, tone: "normal" };
  return { text: `Due ${formatDate(due)}`, tone: "normal" };
}

export function initials(name: string): string {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join("") || "?";
}

export function slugify(name: string): string {
  return name.toLowerCase().trim().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}
