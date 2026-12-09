"use client";
import { Bar, BarChart, CartesianGrid, LabelList, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { formatINR } from "@/lib/format";

// Planned vs spent: one hue in two shades (light = planned, dark = spent), as chosen for the
// redesign. Bars <= 24px with 4px rounded data ends, 2px gap, legend, hover tooltip, and the
// spent figure printed on each bar; the light shade is low-contrast, so a table view sits beside it.
const PLANNED = "#c9cff3";
const SPENT = "#3446c8";
const axis = { fill: "#64748b", fontSize: 12 };
const tip = { borderRadius: 8, border: "1px solid #e2e8f0", fontSize: 12, boxShadow: "0 4px 12px rgb(15 23 42 / 0.08)" };
const short = (v: number) => formatINR(v).replace("₹", "₹");

export function PlannedSpentChart({ rows }: { rows: { name: string; planned: number; spent: number }[] }) {
  const height = Math.max(160, rows.length * 56 + 40);
  return (
    <div style={{ height }} className="w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={rows} layout="vertical" margin={{ top: 4, right: 72, bottom: 4, left: 4 }} barGap={2} barCategoryGap="28%">
          <CartesianGrid stroke="#eef0f3" horizontal={false} />
          <XAxis type="number" tickLine={false} axisLine={false} tick={axis} tickFormatter={short} />
          <YAxis type="category" dataKey="name" tickLine={false} axisLine={{ stroke: "#e2e8f0" }} tick={axis} width={128} />
          <Tooltip cursor={{ fill: "#f8fafc" }} contentStyle={tip} formatter={(v, n) => [formatINR(Number(v)), n]} />
          <Legend verticalAlign="top" align="left" iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12, paddingBottom: 8 }}
            formatter={(value) => <span style={{ color: "#5f6673" }}>{value}</span>} />
          <Bar dataKey="planned" name="Planned" fill={PLANNED} maxBarSize={20} radius={[0, 4, 4, 0]} isAnimationActive={false} />
          <Bar dataKey="spent" name="Spent" fill={SPENT} maxBarSize={20} radius={[0, 4, 4, 0]} isAnimationActive={false}>
            <LabelList dataKey="spent" position="right" formatter={(v) => short(Number(v))} style={{ fill: "#334155", fontSize: 11 }} />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Spend by category: ranked horizontal bars, one hue (accent), value at the end of each bar. */
export function CategoryChart({ rows }: { rows: { name: string; amount: number }[] }) {
  const height = Math.max(120, rows.length * 34 + 20);
  return (
    <div style={{ height }} className="w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={rows} layout="vertical" margin={{ top: 0, right: 72, bottom: 0, left: 4 }} barCategoryGap="30%">
          <XAxis type="number" hide />
          <YAxis type="category" dataKey="name" tickLine={false} axisLine={false} tick={axis} width={160} />
          <Tooltip cursor={{ fill: "#f8fafc" }} contentStyle={tip} formatter={(v) => [formatINR(Number(v)), "Spent"]} />
          <Bar dataKey="amount" fill="#3446C8" maxBarSize={18} radius={[0, 4, 4, 0]} isAnimationActive={false}>
            <LabelList dataKey="amount" position="right" formatter={(v) => short(Number(v))} style={{ fill: "#334155", fontSize: 11 }} />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Monthly planned vs spent (vertical, the sample's Overview/Budget chart). Values in rupees. */
export function MonthlyPlannedSpentChart({ rows }: { rows: { month: string; planned: number; spent: number }[] }) {
  const lakh = (v: number) => (v >= 1e5 ? (v / 1e5).toFixed(1) : (v / 1e5).toFixed(2));
  return (
    <div className="h-64 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={rows} margin={{ top: 18, right: 8, bottom: 0, left: 8 }} barGap={2} barCategoryGap="30%">
          <XAxis dataKey="month" tickLine={false} axisLine={false} tick={axis} />
          <YAxis hide />
          <Tooltip cursor={{ fill: "#f6f7f9" }} contentStyle={tip} formatter={(v, n) => [formatINR(Number(v)), n]} />
          <Legend verticalAlign="bottom" align="left" iconType="square" iconSize={10} wrapperStyle={{ fontSize: 12, paddingTop: 8 }}
            formatter={(value) => <span style={{ color: "#5f6673" }}>{value}</span>} />
          <Bar dataKey="planned" name="Planned" fill={PLANNED} maxBarSize={20} radius={[4, 4, 0, 0]} isAnimationActive={false} />
          <Bar dataKey="spent" name="Spent" fill={SPENT} maxBarSize={20} radius={[4, 4, 0, 0]} isAnimationActive={false}>
            <LabelList dataKey="spent" position="top" formatter={(v) => (Number(v) ? lakh(Number(v)) : "")} style={{ fill: "#5f6673", fontSize: 11 }} />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
