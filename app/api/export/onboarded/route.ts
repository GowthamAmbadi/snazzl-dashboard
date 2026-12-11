import ExcelJS from "exceljs";
import { NextResponse, type NextRequest } from "next/server";
import { CATEGORIES } from "@/lib/br";
import { brContext } from "@/lib/br-data";
import { loadOnboarded, ownerDetailsMissing } from "@/lib/br-onboarded";
import { todayIST } from "@/lib/format";
import { displayName } from "@/lib/viewer";

/**
 * Onboarded brands as an Excel file, with the same filters as the page. Runs as the signed-in
 * user, so it contains only the brands they can see (members: their own; the BR head and
 * Super Admins: everyone's). Partner passwords are never included; the MOU is listed by
 * name only (opening it needs the app).
 */
export async function GET(request: NextRequest) {
  const ctx = await brContext();
  const sp = Object.fromEntries(request.nextUrl.searchParams.entries());
  const { rows, brand } = await loadOnboarded(ctx, sp);

  const wb = new ExcelJS.Workbook();
  wb.creator = "Snazzl.";
  wb.created = new Date();
  const ws = wb.addWorksheet("Onboarded brands", { views: [{ state: "frozen", xSplit: 1, ySplit: 1 }] });
  ws.columns = [
    { header: "Brand", key: "brand", width: 28 },
    { header: "Snazzl. owner", key: "owner", width: 20 },
    { header: "Category", key: "category", width: 11 },
    { header: "Contact", key: "contact", width: 20 },
    { header: "Area", key: "area", width: 20 },
    { header: "Map link", key: "map", width: 30 },
    { header: "Onboarded on", key: "on", width: 13, style: { numFmt: "dd/mm/yyyy" } },
    { header: "Agreement", key: "agreement", width: 24 },
    { header: "Commission %", key: "commission", width: 13, style: { numFmt: "0.##" } },
    { header: "Catalogue", key: "catalogue", width: 11 },
    { header: "App integration", key: "app", width: 14 },
    { header: "Brand owner", key: "ownerName", width: 22 },
    { header: "Owner phone", key: "ownerPhone", width: 16 },
    { header: "Owner personal email", key: "ownerEmail", width: 28 },
    { header: "MOU", key: "mou", width: 28 },
    { header: "MOU uploaded on", key: "mouOn", width: 15, style: { numFmt: "dd/mm/yyyy" } },
  ];
  const dateOnly = (iso: string | null) => (iso ? new Date(`${iso.slice(0, 10)}T00:00:00Z`) : null);
  for (const o of rows) {
    const b = brand.get(o.brand_id);
    ws.addRow({
      brand: b?.name ?? "",
      owner: b ? ctx.ownerNames(b.list_id) : "",
      category: CATEGORIES.find((c) => c.value === o.category)?.label ?? "",
      contact: o.contact,
      area: o.area,
      map: o.map_link,
      on: dateOnly(o.onboarded_on),
      agreement: o.agreement,
      commission: o.commission_pct === null ? null : Number(o.commission_pct),
      catalogue: o.catalogue_status === "done" ? "Done" : "Not done",
      app: o.app_integration ? "Yes" : "No",
      ownerName: o.owner_name || (ownerDetailsMissing(o) ? "(missing)" : ""),
      ownerPhone: o.owner_phone,
      ownerEmail: o.owner_email,
      mou: o.mou_path ? o.mou_name || "Uploaded" : "Missing",
      mouOn: o.mou_uploaded_at ? dateOnly(new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date(o.mou_uploaded_at))) : null,
    });
  }
  const head = ws.getRow(1);
  head.font = { bold: true, color: { argb: "FFFFFFFF" } };
  head.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF3446C8" } };
  head.alignment = { vertical: "middle" };
  head.height = 20;
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: ws.columns.length } };
  // Phone numbers stay text (no scientific notation, leading + kept).
  ws.getColumn("ownerPhone").numFmt = "@";

  const buf = await wb.xlsx.writeBuffer();
  const who = displayName(ctx.v.profile).replace(/[^A-Za-z0-9]+/g, "-").toLowerCase();
  return new NextResponse(new Uint8Array(buf as ArrayBuffer), {
    headers: {
      "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "content-disposition": `attachment; filename="snazzl-onboarded-brands-${todayIST()}${ctx.isManager ? "" : `-${who}`}.xlsx"`,
      "cache-control": "no-store",
    },
  });
}
