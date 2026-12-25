import { cn } from "@/lib/utils";

/** Events listed at each run, oldest first. A failed run is a short red bar with its own label. */
export function HistoryStrip({
  history,
  labels,
}: {
  history: { listed: number; ok: boolean; title?: string }[];
  labels: { ok: (n: number) => string; failed: string; summary: string };
}) {
  const max = Math.max(1, ...history.map((h) => h.listed));
  const failures = history.filter((h) => !h.ok).length;
  return (
    <div
      role="img"
      aria-label={`${labels.summary}: ${history.length}, ${labels.failed}: ${failures}`}
      className="flex h-6 w-[156px] items-end gap-[2px]"
    >
      {history.slice(-26).map((h, i) => (
        <span
          key={i}
          title={[h.title, h.ok ? labels.ok(h.listed) : labels.failed].filter(Boolean).join(": ")}
          className="flex h-full w-1 items-end"
        >
          <i
            className={cn("w-full rounded-t-[1px]", h.ok ? "bg-primary" : "bg-destructive")}
            style={{ height: h.ok ? `${Math.max(8, (h.listed / max) * 100)}%` : "30%" }}
          />
        </span>
      ))}
    </div>
  );
}

/** Horizontal bars with the value written at the end, so the chart is its own table. */
export function BarList({ items }: { items: { label: string; value: number }[] }) {
  const max = Math.max(1, ...items.map((i) => i.value));
  return (
    <dl className="grid grid-cols-[max-content_1fr] items-center gap-x-3 gap-y-1.5">
      {items.map((i) => (
        <div key={i.label} className="contents">
          <dt className="first-letter:uppercase">{i.label}</dt>
          <dd className="flex items-center gap-2">
            <i
              aria-hidden
              className="h-3 rounded-r-[3px] bg-primary"
              style={{ width: `calc((100% - 2.5rem) * ${i.value / max})` }}
            />
            <span className="data text-[15px]">{i.value}</span>
          </dd>
        </div>
      ))}
    </dl>
  );
}
