"use client";
import { useState } from "react";
import { Star } from "lucide-react";
import { saveReview } from "@/app/(app)/settlements/actions";
import { ActionForm, SubmitButton } from "@/components/ui/action-form";
import { Field, Select, Textarea } from "@/components/ui/field";

export function ReviewForm({
  userId, months, existing,
}: { userId: string; months: { value: string; label: string }[]; existing: Record<string, { rating: number; strengths: string; improvements: string }> }) {
  const [month, setMonth] = useState(months[0]?.value ?? "");
  const cur = existing[month];
  const [rating, setRating] = useState(cur?.rating ?? 0);
  return (
    <ActionForm action={saveReview} className="space-y-3">
      <input type="hidden" name="user_id" value={userId} />
      <input type="hidden" name="rating" value={rating || ""} />
      <Field label="Month" htmlFor="rv-month">
        <Select id="rv-month" name="period_month" value={month} onChange={(e) => { setMonth(e.target.value); setRating(existing[e.target.value]?.rating ?? 0); }}>
          {months.map((m) => <option key={m.value} value={m.value}>{m.label}{existing[m.value] ? " (reviewed)" : ""}</option>)}
        </Select>
      </Field>
      <fieldset>
        <legend className="mb-1 text-xs font-medium text-slate-600">Rating</legend>
        <div className="flex gap-1" role="radiogroup" aria-label="Rating">
          {[1, 2, 3, 4, 5].map((n) => (
            <button key={n} type="button" role="radio" aria-checked={rating === n} aria-label={`${n} of 5`} onClick={() => setRating(n)}
              className="rounded p-0.5 text-amber-500 hover:scale-110">
              <Star className="h-6 w-6" fill={n <= rating ? "currentColor" : "none"} />
            </button>
          ))}
          <span className="ml-2 self-center text-sm text-slate-600">{rating ? ["", "Needs significant improvement", "Below expectations", "Meets expectations", "Exceeds expectations", "Outstanding"][rating] : "Choose 1–5"}</span>
        </div>
      </fieldset>
      <Field label="Strengths" htmlFor="rv-str"><Textarea key={`s-${month}`} id="rv-str" name="strengths" rows={2} defaultValue={cur?.strengths} /></Field>
      <Field label="To improve" htmlFor="rv-imp"><Textarea key={`i-${month}`} id="rv-imp" name="improvements" rows={2} defaultValue={cur?.improvements} /></Field>
      <SubmitButton>Save review</SubmitButton>
    </ActionForm>
  );
}

export function Stars({ rating }: { rating: number | null | undefined }) {
  if (!rating) return <span className="text-xs text-slate-400">Not reviewed</span>;
  return (
    <span className="inline-flex items-center gap-0.5 text-amber-500" aria-label={`${rating} of 5`} title={`${rating} of 5`}>
      {[1, 2, 3, 4, 5].map((n) => <Star key={n} className="h-3.5 w-3.5" fill={n <= rating ? "currentColor" : "none"} />)}
    </span>
  );
}
