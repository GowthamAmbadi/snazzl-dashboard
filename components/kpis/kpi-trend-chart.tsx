"use client";
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

interface Point { label: string; longLabel: string; actual: number | null }

/**
 * KPI trend: one series (no legend; the page title names it), 2px accent line, 8px markers
 * with a surface ring, hairline solid grid, target as a labelled reference line, and a
 * crosshair tooltip. The table under the chart is the accessible view of the same data.
 */
export function KpiTrendChart({ points, target, unit }: { points: Point[]; target: number; unit: string }) {
  const fmt = (v: number) => (unit === "%" ? `${v}%` : unit ? `${v.toLocaleString("en-IN")} ${unit}` : v.toLocaleString("en-IN"));
  return (
    <div className="h-64 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={points} margin={{ top: 16, right: 56, bottom: 0, left: 0 }}>
          <CartesianGrid stroke="#eef0f3" strokeWidth={1} vertical={false} />
          <XAxis dataKey="label" tickLine={false} axisLine={{ stroke: "#e2e8f0" }} tick={{ fill: "#64748b", fontSize: 12 }} />
          <YAxis tickLine={false} axisLine={false} tick={{ fill: "#64748b", fontSize: 12 }} width={48} allowDecimals={false}
            domain={[0, (dataMax: number) => Math.ceil(Math.max(dataMax, target) * 1.15)]} />
          <ReferenceLine y={target} stroke="#94a3b8" strokeWidth={1}
            label={{ value: `Target ${fmt(target)}`, position: "right", fill: "#475569", fontSize: 11 }} />
          <Tooltip
            cursor={{ stroke: "#cbd5e1", strokeWidth: 1 }}
            contentStyle={{ borderRadius: 8, border: "1px solid #e2e8f0", fontSize: 12, boxShadow: "0 4px 12px rgb(15 23 42 / 0.08)" }}
            labelFormatter={(_, payload) => (payload?.[0]?.payload as Point | undefined)?.longLabel ?? ""}
            formatter={(v) => [v === null || v === undefined ? "No data" : fmt(Number(v)), "Actual"]}
          />
          <Line type="monotone" dataKey="actual" stroke="#3446C8" strokeWidth={2} connectNulls={false}
            dot={{ r: 4, fill: "#3446C8", stroke: "#ffffff", strokeWidth: 2 }}
            activeDot={{ r: 6, fill: "#3446C8", stroke: "#ffffff", strokeWidth: 2 }} isAnimationActive={false} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
