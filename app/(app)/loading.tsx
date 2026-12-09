/**
 * Shown instantly when you switch pages, while the server prepares the new one, so a click never
 * feels frozen. Shapes mirror the real layout: header, stat cards, two content cards.
 */
export default function Loading() {
  const bar = "rounded-md bg-slate-200/70";
  return (
    <div className="animate-pulse" aria-busy="true" aria-label="Loading">
      <div className={`${bar} h-7 w-48`} />
      <div className={`${bar} mt-2 h-4 w-72`} />
      <div className="mb-[18px] mt-6 grid grid-cols-2 gap-[18px] lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="rounded-xl border border-slate-200 bg-white p-5">
            <div className={`${bar} h-3.5 w-24`} />
            <div className={`${bar} mt-3 h-8 w-16`} />
            <div className={`${bar} mt-2 h-3 w-28`} />
          </div>
        ))}
      </div>
      <div className="grid gap-[18px] lg:grid-cols-2">
        {[0, 1].map((i) => (
          <div key={i} className="rounded-xl border border-slate-200 bg-white p-5">
            <div className={`${bar} h-4 w-32`} />
            {[0, 1, 2, 3].map((j) => <div key={j} className={`${bar} mt-4 h-4 w-full`} />)}
          </div>
        ))}
      </div>
    </div>
  );
}
