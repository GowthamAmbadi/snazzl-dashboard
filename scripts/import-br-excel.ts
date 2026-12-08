// One-time import of the Business Relations Excel file.
//
//   npm run import:br -- --file "C:\path\Snazzl Business Leads CRM.xlsx"            (dry run: preview + problems)
//   npm run import:br -- --file "C:\path\Snazzl Business Leads CRM.xlsx" --commit   (saves)
//
// - Keep the Excel file OUTSIDE the code repository (it holds partner passwords).
// - Passwords go straight into the encrypted store through the database; they are never printed,
//   logged or written to the report. Any unnamed/"Column1" column on the credentials sheet is never read.
// - Stage: from the Status column; where empty, green rows = Onboarded, red rows = Denied Partnership.
// - Partner status: from the row colour (orange/peach = Details needed, blue = Ready to onboard, green = Onboarded).
// - Total rows and colour-legend rows are skipped. Expenses are not imported here (they wait until the
//   team has signed in, so they can be recorded as each person's claims).
// - Safe to re-run: brands already in Snazzl are skipped.
import ExcelJS from "exceljs";
import { createClient } from "@supabase/supabase-js";
import { writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { arg, loadEnv } from "./_env";

type Stage = "not_set" | "follow_up_required" | "re_approach_required" | "documents_to_be_signed" | "onboarded" | "catalogue_uploaded" | "denied_partnership";
type Category = "men" | "women" | "kids" | "mixed" | "other";
type PartnerStatus = "details_needed" | "ready_to_onboard" | "onboarded";

interface BrandRow {
  key: string; name: string; list: string; sheet: string; row: number; stage: Stage; stageFrom: string; remarks: string;
  lead_name: string; lead_role: string; phone: string; lead_status: string; last_contacted: string | null;
  next_follow_up: string | null; poc: string; location: string;
}
interface OnboardedRow {
  key: string; name: string; row: number; category: Category | null; categoryRaw: string; contact: string; designation: string;
  email: string; phone: string; onboarded_on: string | null; agreement: string; commission_pct: number | null;
  map_link: string; area: string; catalogue_status: "pending" | "half_done" | "done";
}
interface CredentialRow {
  key: string; name: string; row: number; contact_name: string; email: string; phone: string; map_link: string;
  status: PartnerStatus; colour: string; password: string | null;   // password: never printed
}

const problems: { kind: string; where: string; detail: string }[] = [];
const problem = (kind: string, where: string, detail: string) => problems.push({ kind, where, detail });

// ---------------------------------------------------------------- cell helpers
function text(v: ExcelJS.CellValue): string {
  if (v === null || v === undefined) return "";
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === "object") {
    const o = v as unknown as Record<string, unknown>;
    if (Array.isArray(o.richText)) return (o.richText as { text: string }[]).map((t) => t.text).join("").trim();
    if (typeof o.text === "string") return o.text.trim();
    if (o.text && typeof o.text === "object") return text(o.text as ExcelJS.CellValue);
    if (o.result !== undefined) return String(o.result).trim();
    if (typeof o.hyperlink === "string") return o.hyperlink;
    return "";
  }
  return String(v).trim();
}
function link(v: ExcelJS.CellValue): string {
  if (v && typeof v === "object" && !(v instanceof Date)) {
    const o = v as unknown as Record<string, unknown>;
    if (typeof o.hyperlink === "string") return o.hyperlink.replace(/^mailto:/i, "");
  }
  const t = text(v);
  return /^https?:\/\//i.test(t) ? t : "";
}
const keyOf = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "");
/** Looser key for matching across sheets: ignores "the", "and", "&". Outlet names in brackets are kept. */
const LOOSE_WORDS = new RegExp(String.raw`\b(the|and)\b|&`, "g");
const looseKey = (name: string) => keyOf(name.toLowerCase().replace(LOOSE_WORDS, " "));
const cleanName = (name: string) => name.replace(/\s+/g, " ").trim();

function rgb(argb?: string): [number, number, number] | null {
  if (!argb || !/^[0-9A-F]{8}$/i.test(argb)) return null;
  return [parseInt(argb.slice(2, 4), 16), parseInt(argb.slice(4, 6), 16), parseInt(argb.slice(6, 8), 16)];
}
function rowColour(row: ExcelJS.Row): string {
  const f = row.getCell(1).fill as ExcelJS.FillPattern | undefined;
  return f?.fgColor?.argb ?? "none";
}
function colourFamily(argb: string): "green" | "red" | "blue" | "orange" | "dark" | "white" | "other" {
  const c = rgb(argb);
  if (!c) return "other";
  const [r, g, b] = c;
  if (r > 235 && g > 235 && b > 235) return "white";
  if (r < 70 && g < 70 && b < 90) return "dark";
  if (r > 200 && g < 90 && b < 90) return "red";
  if (g > r + 15 && g > b + 15) return "green";
  if (b > r + 15 && b >= g - 10) return "blue";
  if (r > 200 && g > 120 && b < 190 && r > b + 30) return "orange";
  return "other";
}

// ---------------------------------------------------------------- dates (India: day first)
const TODAY = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
function ymd(y: number, m: number, d: number): string | null {
  if (y < 100) y += 2000;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return dt.toISOString().slice(0, 10);
}
/** Returns an ISO date and flags swapped/ambiguous day-month values. `past` = the date can't be in the future. */
function parseDate(v: ExcelJS.CellValue, where: string, field: string, past = true): string | null {
  if (v === null || v === undefined || v === "") return null;
  if (v instanceof Date) {
    const iso = v.toISOString().slice(0, 10);
    const [y, m, d] = iso.split("-").map(Number);
    if (past && iso > TODAY && d <= 12) {
      const swapped = ymd(y, d, m);
      if (swapped && swapped <= TODAY) {
        problem("Swapped day/month", where, `${field}: ${iso} is in the future; used ${swapped} (day and month swapped)`);
        return swapped;
      }
    }
    if (past && iso > TODAY) problem("Date in the future", where, `${field}: ${iso}`);
    return iso;
  }
  const s = text(v).toLowerCase().replace(/(\d)(st|nd|rd|th)\b/g, "$1").replace(/,/g, " ").replace(/\s+/g, " ").trim();
  if (!s) return null;
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (m) return ymd(+m[1], +m[2], +m[3]);
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})(?:[-/.](\d{2,4}))?$/);
  if (m) {
    const a = +m[1], b = +m[2], y = m[3] ? +m[3] : +TODAY.slice(0, 4);
    const dayFirst = ymd(y, b, a);
    const monthFirst = ymd(y, a, b);
    if (dayFirst && monthFirst && a !== b) {
      if (past && dayFirst > TODAY && monthFirst <= TODAY) {
        problem("Swapped day/month", where, `${field}: "${text(v)}" read as ${monthFirst} (day-first would be in the future)`);
        return monthFirst;
      }
      problem("Ambiguous date", where, `${field}: "${text(v)}" read as ${dayFirst} (day first); could be ${monthFirst}`);
    }
    if (!dayFirst && monthFirst) problem("Swapped day/month", where, `${field}: "${text(v)}" read as ${monthFirst} (month first)`);
    return dayFirst ?? monthFirst;
  }
  const monthOf = (w: string) => MONTHS[w.slice(0, 4)] ?? MONTHS[w.slice(0, 3)];
  m = s.match(/^(\d{1,2}) ([a-z]{3,9})(?: (\d{2,4}))?$/);
  if (m && monthOf(m[2])) return ymd(m[3] ? +m[3] : +TODAY.slice(0, 4), monthOf(m[2]), +m[1]);
  m = s.match(/^([a-z]{3,9}) (\d{1,2})(?: (\d{2,4}))?$/);
  if (m && monthOf(m[1])) return ymd(m[3] ? +m[3] : +TODAY.slice(0, 4), monthOf(m[1]), +m[2]);
  problem("Unreadable date", where, `${field}: "${text(v)}" (left empty)`);
  return null;
}

// ---------------------------------------------------------------- value mapping
const STAGE_MAP: Record<string, Stage> = {
  "not set": "not_set", "follow up required": "follow_up_required", "follow-up required": "follow_up_required",
  "re approach required": "re_approach_required", "reapproach required": "re_approach_required", "re-approach required": "re_approach_required",
  "documents to be signed": "documents_to_be_signed", "onboarded": "onboarded", "catalogue uploaded": "catalogue_uploaded",
  "catalog uploaded": "catalogue_uploaded", "denied partnership": "denied_partnership", "denied": "denied_partnership",
};
function mapCategory(raw: string): Category | null {
  const s = raw.toLowerCase();
  if (!s) return null;
  if (/^all$/.test(s)) return "mixed";
  const women = /wom[ae]n|ladies|bridal|ethnic|traditional|saree/.test(s);
  const men = /(^|[^o])m[ae]ns?\b|gents|\bmen'?s\b/.test(s.replace(/wom[ae]ns?/g, ""));
  const kids = /kid|child|hosiery/.test(s);
  const n = [women, men, kids].filter(Boolean).length;
  if (n > 1) return "mixed";
  if (men) return "men";
  if (women) return "women";
  if (kids) return "kids";
  return "other";
}
const BAD_WORDS = /\b(fuck\w*|shit\w*|bitch\w*|bastard|idiot|stupid|moron|dumb|chutiya\w*|madarchod|behenchod|bhenchod|bc|mc|saala|saale|kutta|kutte|harami|gaand\w*|lund|randi|bloody)\b/i;

// ---------------------------------------------------------------- read workbook
async function readWorkbook(path: string) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(path);
  const brands: BrandRow[] = [];
  let onboarded: OnboardedRow[] = [];
  let credentials: CredentialRow[] = [];
  let expenseRows = 0;

  for (const ws of wb.worksheets) {
    const headers: Record<string, number> = {};
    ws.getRow(1).eachCell({ includeEmpty: true }, (c, col) => {
      const h = text(c.value).toLowerCase();
      if (h && headers[h] === undefined) headers[h] = col;
    });
    const col = (...names: string[]) => { for (const n of names) { const k = Object.keys(headers).find((h) => h === n || h.startsWith(n)); if (k) return headers[k]; } return 0; };
    const get = (row: ExcelJS.Row, c: number) => (c ? row.getCell(c).value : null);

    if (/ac?quisi?tion/i.test(ws.name)) {   // the file spells it both "Acquisition" and "Aquisition"
      const owner = (ws.name.match(/\(([^)]+)\)/)?.[1] ?? ws.name).split(",").map((s) => s.trim()).filter(Boolean).join(", ");
      const c = {
        brand: col("brand"), lead: col("lead name"), role: col("role"), phone: col("phone"), leadStatus: col("lead status"),
        last: col("last contacted"), next: col("next follow"), remarks: col("remarks"), status: col("status"), poc: col("snazzl poc", "poc"), location: col("location"),
      };
      ws.eachRow({ includeEmpty: false }, (row, n) => {
        if (n === 1) return;
        const name = cleanName(text(get(row, c.brand)));
        const where = `${ws.name} row ${n}`;
        const values = [c.lead, c.role, c.phone, c.leadStatus, c.last, c.next, c.remarks, c.status, c.location].map((x) => text(get(row, x))).filter(Boolean);
        if (!name) return;
        if (/^total/i.test(name) || values.some((x) => /^total\b/i.test(x))) return;   // totals
        if (!values.length && (/legend|colou?r|^(green|red|blue|orange|yellow)\b/i.test(name) || STAGE_MAP[name.toLowerCase()])) return; // legend
        const statusText = text(get(row, c.status)).toLowerCase().replace(/\s+/g, " ");
        let stage: Stage = "not_set";
        let stageFrom = "empty";
        if (statusText) {
          if (STAGE_MAP[statusText]) { stage = STAGE_MAP[statusText]; stageFrom = "Status column"; }
          else problem("Unknown status", where, `"${text(get(row, c.status))}" (imported as Not set)`);
        } else {
          const fam = colourFamily(rowColour(row));
          if (fam === "green") { stage = "onboarded"; stageFrom = "green row"; }
          else if (fam === "red") { stage = "denied_partnership"; stageFrom = "red row"; }
        }
        const remarks = text(get(row, c.remarks));
        if (BAD_WORDS.test(remarks)) problem("Remark to review", where, `${name}: "${remarks.slice(0, 120)}"`);
        if (values.length <= 1) problem("Almost empty row", where, `${name}: only ${values.length ? `"${values[0]}"` : "the brand name"}`);
        brands.push({
          key: keyOf(name), name, list: owner, sheet: ws.name, row: n, stage, stageFrom, remarks,
          lead_name: text(get(row, c.lead)), lead_role: text(get(row, c.role)), phone: text(get(row, c.phone)),
          lead_status: text(get(row, c.leadStatus)), last_contacted: parseDate(get(row, c.last), where, "Last contacted"),
          next_follow_up: parseDate(get(row, c.next), where, "Next follow-up", false), poc: text(get(row, c.poc)), location: text(get(row, c.location)),
        });
      });
    } else if (/onboarded/i.test(ws.name)) {
      const c = {
        brand: col("brand"), category: col("category"), contact: col("primary contact", "contact"), designation: col("designation"),
        email: col("email"), phone: col("phone"), date: col("date onboarded", "date"), agreement: col("agreement"),
        commission: col("comission", "commission"), location: col("location"), locality: col("locality"), catalogue: col("catalogue"),
      };
      ws.eachRow({ includeEmpty: false }, (row, n) => {
        if (n === 1) return;
        const name = cleanName(text(get(row, c.brand)));
        if (!name || /^total/i.test(name)) return;
        const where = `${ws.name} row ${n}`;
        const categoryRaw = text(get(row, c.category));
        const commission = text(get(row, c.commission));
        const pct = commission === "" ? null : Number(commission.replace(/%/g, ""));
        if (pct === null) problem("Missing commission", where, name);
        else if (!(pct >= 0 && pct <= 100)) problem("Odd commission", where, `${name}: "${commission}" (left empty)`);
        const cat = text(get(row, c.catalogue)).toLowerCase();
        const loc = get(row, c.location);
        onboarded.push({
          key: keyOf(name), name, row: n, category: mapCategory(categoryRaw), categoryRaw,
          contact: text(get(row, c.contact)), designation: text(get(row, c.designation)),
          email: link(get(row, c.email)) || text(get(row, c.email)).replace(/^n\/?a$/i, ""), phone: text(get(row, c.phone)),
          onboarded_on: parseDate(get(row, c.date), where, "Date onboarded"), agreement: text(get(row, c.agreement)),
          commission_pct: pct !== null && pct >= 0 && pct <= 100 ? pct : null,
          map_link: link(loc), area: text(get(row, c.locality)) || (link(loc) ? "" : text(loc)),
          catalogue_status: /^done$/.test(cat) ? "done" : /50|half|partial/.test(cat) ? "half_done" : "pending",
        });
      });
    } else if (/credential/i.test(ws.name)) {
      const c = { brand: col("brand"), contact: col("contact"), email: col("email"), phone: col("phone"), maps: col("maps", "map", "location"), password: col("password") };
      let inLegend = false;
      ws.eachRow({ includeEmpty: false }, (row, n) => {
        if (n === 1) return;
        const name = cleanName(text(get(row, c.brand)));
        if (!name || /^total/i.test(name)) return;
        // Colour legend: a "legend" title row, then one row per status. Skip them all.
        if (/legend/i.test(name)) { inLegend = true; return; }
        if (inLegend || /^(details needed|ready to onboard|onboarded)$/i.test(name)) return;
        const where = `${ws.name} row ${n}`;
        const argb = rowColour(row);
        const fam = colourFamily(argb);
        let status: PartnerStatus = "details_needed";
        if (fam === "green") status = "onboarded";
        else if (fam === "blue") {
          status = "ready_to_onboard";
          const c3 = rgb(argb);
          if (c3 && c3[0] > 180 && c3[1] > 220) problem("Unclear row colour", where, `${name}: light blue ${argb}, treated as Ready to onboard`);
        } else if (fam !== "orange") problem("Unclear row colour", where, `${name}: colour ${argb}, treated as Details needed`);
        const pw = c.password ? text(get(row, c.password)) : "";
        const emailCell = get(row, c.email);
        let email = link(emailCell) || text(emailCell);
        if (email && !/@/.test(email)) { problem("Email column has no email", where, `${name}: not an email address (left empty)`); email = ""; }
        credentials.push({
          key: keyOf(name), name, row: n, contact_name: text(get(row, c.contact)), email, phone: text(get(row, c.phone)),
          map_link: link(get(row, c.maps)), status, colour: argb, password: pw || null,
        });
      });
    } else if (/expense/i.test(ws.name)) {
      ws.eachRow({ includeEmpty: false }, (row, n) => { if (n > 1 && text(row.getCell(3).value) && !/total/i.test(text(row.getCell(3).value))) expenseRows++; });
    } else {
      problem("Sheet not imported", ws.name, "Unrecognised sheet");
    }
  }

  // Duplicates: one record per brand. Keep the first; report the rest.
  const seen = new Map<string, BrandRow>();
  const unique: BrandRow[] = [];
  for (const b of brands) {
    const first = seen.get(b.key);
    if (!first) { seen.set(b.key, b); unique.push(b); continue; }
    problem("Duplicate brand", `${b.sheet} row ${b.row}`, `${b.name}: already on ${first.sheet} row ${first.row} (kept that one)`);
  }
  const dupO = new Set<string>();
  onboarded = onboarded.filter((o) => { if (dupO.has(o.key)) { problem("Duplicate brand", `Onboarded row ${o.row}`, o.name); return false; } dupO.add(o.key); return true; });
  const dupC = new Set<string>();
  credentials = credentials.filter((o) => { if (dupC.has(o.key)) { problem("Duplicate brand", `Credentials row ${o.row}`, o.name); return false; } dupC.add(o.key); return true; });

  // Inconsistent categories: show the mapping once per distinct spelling.
  const catMap = new Map<string, string>();
  for (const o of onboarded) if (o.categoryRaw) catMap.set(o.categoryRaw, o.category ?? "-");
  for (const [raw, mapped] of catMap) problem("Category mapping", "Onboarded Brands", `"${raw}" → ${mapped}`);
  return { brands: unique, onboarded, credentials, expenseRows };
}

// ---------------------------------------------------------------- main
const ONBOARDED_LIST = "Onboarded (imported)";

async function main() {
  const file = arg("file");
  if (!file) { console.error('Usage: npm run import:br -- --file "C:\\path\\file.xlsx" [--commit]'); process.exit(1); }
  const abs = resolve(file);
  if (abs.toLowerCase().startsWith(resolve(".").toLowerCase())) {
    console.error("Keep the Excel file outside the code repository, then point --file at it.");
    process.exit(1);
  }
  const commit = process.argv.includes("--commit");
  const { url, secret } = loadEnv();
  const db = createClient(url, secret, { auth: { persistSession: false } });

  const data = await readWorkbook(abs);
  const { data: existing } = await db.from("brands").select("name");
  const existingKeys = new Set((existing ?? []).map((b) => keyOf(b.name)));
  const brandKeys = new Map(data.brands.map((b) => [b.key, b]));
  // Re-key onboarded and credential rows to an existing brand when only "the"/"and"/"&" differ.
  const loose = new Map(data.brands.map((b) => [looseKey(b.name), b.key]));
  for (const o of [...data.onboarded, ...data.credentials]) {
    if (brandKeys.has(o.key)) continue;
    const k = loose.get(looseKey(o.name));
    if (k) { problem("Matched by similar name", o.name, `matched to "${brandKeys.get(k)!.name}"`); o.key = k; }
  }
  for (const c of data.credentials) {
    if (brandKeys.has(c.key)) continue;
    const o = data.onboarded.find((x) => looseKey(x.name) === looseKey(c.name));
    if (o) { if (o.key !== c.key) problem("Matched by similar name", c.name, `matched to onboarded "${o.name}"`); c.key = o.key; }
  }

  // Onboarded-sheet brands not on any acquisition sheet go to the "Onboarded (imported)" list.
  const extra: BrandRow[] = [];
  for (const o of data.onboarded) {
    if (brandKeys.has(o.key)) continue;
    const b: BrandRow = { key: o.key, name: o.name, list: ONBOARDED_LIST, sheet: "Onboarded Brands", row: o.row, stage: "onboarded", stageFrom: "Onboarded sheet",
      remarks: "", lead_name: o.contact, lead_role: o.designation, phone: o.phone, lead_status: "", last_contacted: null, next_follow_up: null, poc: "", location: o.area };
    extra.push(b); brandKeys.set(o.key, b);
  }
  for (const c of data.credentials) {
    if (brandKeys.has(c.key)) continue;
    problem("Credential without a brand", `Credentials row ${c.row}`, `${c.name}: added to "${ONBOARDED_LIST}"`);
    const b: BrandRow = { key: c.key, name: c.name, list: ONBOARDED_LIST, sheet: "Partners Credentials", row: c.row, stage: "onboarded", stageFrom: "Credentials sheet",
      remarks: "", lead_name: c.contact_name, lead_role: "", phone: c.phone, lead_status: "", last_contacted: null, next_follow_up: null, poc: "", location: "" };
    extra.push(b); brandKeys.set(c.key, b);
  }
  // Brands on the Onboarded sheet become Onboarded (unless already further along).
  for (const o of data.onboarded) {
    const b = brandKeys.get(o.key)!;
    if (b.stage !== "onboarded" && b.stage !== "catalogue_uploaded") {
      if (b.stage !== "not_set") problem("Stage changed by Onboarded sheet", `${b.sheet} row ${b.row}`, `${b.name}: ${b.stage} → onboarded (listed on Onboarded Brands)`);
      b.stage = "onboarded"; b.stageFrom = "Onboarded sheet";
    }
  }
  const all = [...data.brands, ...extra];
  const toAdd = all.filter((b) => !existingKeys.has(b.key));
  for (const b of all.filter((x) => existingKeys.has(x.key))) problem("Already in Snazzl", `${b.sheet} row ${b.row}`, `${b.name} (skipped)`);

  // ---------- Preview report (no passwords, ever)
  const lists = [...new Set(all.map((b) => b.list))];
  const byStage = (rows: BrandRow[]) => rows.reduce<Record<string, number>>((m, b) => ((m[b.stage] = (m[b.stage] ?? 0) + 1), m), {});
  const lines: string[] = [];
  lines.push(`# Snazzl import preview`, ``, `File: ${abs}`, `Date: ${TODAY}`, `Mode: ${commit ? "COMMIT" : "dry run (nothing saved)"}`, ``);
  lines.push(`## What will be imported`, ``);
  lines.push(`| List | Brands | Stages |`, `|---|---|---|`);
  for (const l of lists) {
    const rows = toAdd.filter((b) => b.list === l);
    lines.push(`| ${l} | ${rows.length} | ${Object.entries(byStage(rows)).map(([k, v]) => `${k.replace(/_/g, " ")}: ${v}`).join(", ")} |`);
  }
  lines.push(``, `- Onboarded brand records: ${data.onboarded.filter((o) => !existingKeys.has(o.key)).length}`);
  lines.push(`- Partner credentials: ${data.credentials.filter((c) => !existingKeys.has(c.key)).length} (passwords present: ${data.credentials.filter((c) => c.password).length}; stored encrypted, never shown here)`);
  lines.push(`- Partner status from row colour: ${Object.entries(data.credentials.reduce<Record<string, number>>((m, c) => ((m[c.status] = (m[c.status] ?? 0) + 1), m), {})).map(([k, v]) => `${k.replace(/_/g, " ")}: ${v}`).join(", ")}`);
  lines.push(`- Stage source: ${Object.entries(all.reduce<Record<string, number>>((m, b) => ((m[b.stageFrom] = (m[b.stageFrom] ?? 0) + 1), m), {})).map(([k, v]) => `${k}: ${v}`).join(", ")}`);
  lines.push(`- Expense rows: ${data.expenseRows} (not imported now; they wait until the team has signed in)`);
  lines.push(``, `## Problems to review (${problems.length})`, ``);
  const kinds = [...new Set(problems.map((p) => p.kind))];
  for (const k of kinds) {
    const ps = problems.filter((p) => p.kind === k);
    lines.push(`### ${k} (${ps.length})`, ``);
    for (const p of ps) lines.push(`- ${p.where}: ${p.detail}`);
    lines.push(``);
  }
  const reportPath = arg("report") ?? join(dirname(abs), "Snazzl import preview.md");
  writeFileSync(reportPath, lines.join("\n"), "utf8");
  console.log(`Preview written to: ${reportPath}`);
  console.log(`Brands to add: ${toAdd.length} | onboarded: ${data.onboarded.length} | credentials: ${data.credentials.length} | problems: ${problems.length}`);
  for (const k of kinds) console.log(`  ${k}: ${problems.filter((p) => p.kind === k).length}`);
  if (!commit) { console.log("Dry run: nothing saved. Re-run with --commit to import."); return; }

  // ---------- Commit
  const listIds = new Map<string, string>();
  for (const l of lists) {
    const { data: found } = await db.from("brand_lists").select("id").ilike("name", l).maybeSingle();
    if (found) { listIds.set(l, found.id); continue; }
    const { data: made, error } = await db.from("brand_lists").insert({ name: l }).select("id").single();
    if (error) throw error;
    listIds.set(l, made.id);
  }
  const brandIds = new Map<string, string>();
  for (const b of toAdd) {
    const { data: made, error } = await db.from("brands").insert({
      list_id: listIds.get(b.list), name: b.name, stage: b.stage, remarks: b.remarks, lead_name: b.lead_name, lead_role: b.lead_role,
      phone: b.phone, lead_status: b.lead_status, last_contacted: b.last_contacted, next_follow_up: b.next_follow_up,
      poc: b.poc, location: b.location, sheet: b.sheet,
    }).select("id").single();
    if (error) throw new Error(`${b.name}: ${error.message}`);
    brandIds.set(b.key, made.id);
    if (b.stage !== "not_set") {
      const { error: hErr } = await db.from("brand_stage_history").insert({
        brand_id: made.id, old_stage: null, new_stage: b.stage,
        remark: b.remarks ? `Imported from Excel (${b.sheet}): ${b.remarks}` : `Imported from Excel (${b.sheet}, ${b.stageFrom})`,
      });
      if (hErr) throw hErr;
    }
  }
  for (const o of data.onboarded) {
    const id = brandIds.get(o.key);
    if (!id) continue;
    const { error } = await db.from("onboarded_brands").insert({
      brand_id: id, category: o.category, contact: o.contact, area: o.area, map_link: o.map_link,
      onboarded_on: o.onboarded_on ?? TODAY, agreement: o.agreement, commission_pct: o.commission_pct, catalogue_status: o.catalogue_status,
    });
    if (error) throw new Error(`${o.name}: ${error.message}`);
  }
  let passwords = 0;
  for (const c of data.credentials) {
    const id = brandIds.get(c.key);
    if (!id) continue;
    const { data: made, error } = await db.from("partner_credentials").insert({
      brand_id: id, contact_name: c.contact_name, email: c.email, phone: c.phone, map_link: c.map_link, status: c.status,
    }).select("id").single();
    if (error) throw new Error(`${c.name}: ${error.message}`);
    if (c.password) {
      const r = await db.rpc("set_partner_password", { p_credential: made.id, p_password: c.password });
      if (r.error) throw new Error(`${c.name}: password not saved (${r.error.message})`);
      passwords++;
    }
  }
  console.log(`Imported: ${brandIds.size} brands, ${data.onboarded.filter((o) => brandIds.has(o.key)).length} onboarded records, ${data.credentials.filter((c) => brandIds.has(c.key)).length} partner credentials (${passwords} passwords stored encrypted).`);
}

main().catch((e) => { console.error(String(e?.message ?? e).replace(/password[^,;]*/gi, "password [hidden]")); process.exit(1); });
