import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import { addDays, isWeekend, type Entry } from "@/lib/events";
import { useI18n } from "@/lib/i18n";
import { cn, smooth } from "@/lib/utils";

/** Narrow screens scroll sideways, so a finger can hit a week. Wide ones show every day at once. */
const minColumn = (width: number) => (width < 640 ? 6.5 : 3);

const MAX_GAP_DAYS = 60;

export const tally = (entries: Entry[]) => {
  const counts = new Map<string, number>();
  for (const e of entries) counts.set(e.day, (counts.get(e.day) ?? 0) + 1);
  return counts;
};

/**
 * One column per day, as tall as the number of events. It is stepped on purpose: a smooth curve
 * would show activity on empty days. The ghost behind is the count before filtering.
 */
export function Ribbon({
  all,
  shown,
  now,
  current,
  onJump,
}: {
  all: Entry[];
  shown: Entry[];
  now: string;
  current: string | null;
  onJump: (day: string) => void;
}) {
  const { t, f } = useI18n();
  const scroller = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [hover, setHover] = useState<number | null>(null);
  const [cursor, setCursor] = useState<number | null>(null);

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setWidth(el.clientWidth));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const { days, totals, later, max } = useMemo(() => {
    const totals = tally(all);
    // One event half a year after the rest would squeeze everything else, so it is only counted.
    const dates = [...totals.keys()];
    const gap = dates.findIndex((d, i) => i > 0 && d > addDays(dates[i - 1] ?? d, MAX_GAP_DAYS));
    const last = (gap > 0 ? dates[gap - 1] : dates.at(-1)) ?? now;
    const days: string[] = [];
    for (let d = now; d <= last || days.length < 28; d = addDays(d, 1)) days.push(d);
    const later = dates.filter((d) => d > last);
    return { days, totals, later, max: Math.max(1, ...totals.values()) };
  }, [all, now]);
  const counts = useMemo(() => tally(shown), [shown]);

  const column = Math.max(minColumn(width), width / days.length);
  const total = column * days.length;
  const currentIndex = current ? days.indexOf(current) : -1;
  const pointed = hover ?? cursor;

  // Keep the marker in view when the ribbon is wider than the screen.
  useEffect(() => {
    const el = scroller.current;
    if (!el || currentIndex < 0 || hover !== null || total <= width) return;
    const x = currentIndex * column;
    if (x < el.scrollLeft + 24 || x > el.scrollLeft + width - 48) {
      el.scrollTo({ left: x - width / 4, behavior: smooth() });
    }
  }, [currentIndex, column, total, width, hover]);

  const label = (i: number) => {
    const day = days[i] ?? now;
    const n = counts.get(day) ?? 0;
    return `${f.shortDate(day)}: ${n === 0 ? t.noEvents : t.events(n)}`;
  };
  const indexAt = (e: MouseEvent) => {
    const box = e.currentTarget.getBoundingClientRect();
    return Math.min(days.length - 1, Math.max(0, Math.floor((e.clientX - box.left) / column)));
  };

  const onKeyDown = (e: KeyboardEvent) => {
    const at = cursor ?? Math.max(0, currentIndex);
    const steps: Partial<Record<string, number>> = {
      ArrowRight: at + 1,
      ArrowUp: at + 1,
      ArrowLeft: at - 1,
      ArrowDown: at - 1,
      PageDown: at + 30,
      PageUp: at - 30,
      Home: 0,
      End: days.length - 1,
    };
    const to = steps[e.key];
    if (e.key === "Enter" || e.key === " ") onJump(days[at] ?? now);
    else if (to !== undefined) {
      const next = Math.min(days.length - 1, Math.max(0, to));
      setCursor(next);
      const el = scroller.current;
      const x = next * column;
      if (el && (x < el.scrollLeft || x > el.scrollLeft + width - 20))
        el.scrollLeft = x - width / 2;
    } else return;
    e.preventDefault();
  };

  const months = days.flatMap((d, i) => (i === 0 || d.endsWith("-01") ? [{ d, i }] : []));
  const labelled = months.filter((m, k) => {
    const next = months[k + 1]?.i ?? days.length;
    return (next - m.i) * column >= 26;
  });
  const [firstLater] = later;
  const barWidth = column > 4 ? column - 1.5 : column - 0.75;
  const share = (n: number) => (n / max) * 100;

  return (
    <div className="relative">
      <div
        ref={scroller}
        // For the label under the pointer. As state, it would draw every column again and again.
        onScroll={(e) => {
          const { scrollLeft, parentElement } = e.currentTarget;
          parentElement?.style.setProperty("--scrolled", `${scrollLeft}px`);
        }}
        className="[scrollbar-width:none] overflow-x-auto overflow-y-hidden rounded-sm"
      >
        <div className="relative" style={{ width: total }}>
          <div
            role="slider"
            tabIndex={0}
            aria-label={t.ribbon}
            aria-valuemin={0}
            aria-valuemax={days.length - 1}
            aria-valuenow={cursor ?? Math.max(0, currentIndex)}
            aria-valuetext={label(cursor ?? Math.max(0, currentIndex))}
            className="relative h-[72px] cursor-pointer select-none focus-visible:-outline-offset-2 sm:h-[88px]"
            style={{ width: total }}
            onPointerMove={(e) => e.pointerType === "mouse" && setHover(indexAt(e))}
            onPointerLeave={() => setHover(null)}
            onClick={(e) => {
              setCursor(null);
              onJump(days[indexAt(e)] ?? now);
            }}
            onKeyDown={onKeyDown}
            onBlur={() => setCursor(null)}
          >
            <div className="absolute inset-x-0 top-1 bottom-6" aria-hidden>
              {days.map((d, i) => {
                const all = totals.get(d) ?? 0;
                const n = counts.get(d) ?? 0;
                return (
                  <div
                    key={d}
                    className={cn("absolute inset-y-0", pointed === i && "bg-ghost")}
                    style={{ left: i * column, width: column }}
                  >
                    {isWeekend(d) && (
                      <i className="absolute -bottom-1 left-0 h-[3px] w-full bg-(--weekend)" />
                    )}
                    {all > n && (
                      <i
                        className={cn(
                          "absolute bottom-0 left-0 bg-ghost",
                          pointed === i && "bg-input",
                        )}
                        style={{ width: barWidth, height: `${share(all)}%` }}
                      />
                    )}
                    <i
                      className={cn(
                        "absolute bottom-0 left-0 transition-[height] duration-200",
                        n > 0 ? "rounded-t-[1px] bg-primary" : "bg-ghost",
                      )}
                      style={{ width: barWidth, height: n > 0 ? `${share(n)}%` : 1 }}
                    />
                  </div>
                );
              })}
            </div>
            {currentIndex >= 0 && (
              <span
                aria-hidden
                className="absolute top-0 bottom-4 border-l-2 border-foreground transition-[left] duration-200"
                style={{ left: currentIndex * column }}
              />
            )}
            {labelled.map(({ d, i }) => (
              <span
                key={d}
                aria-hidden
                className="absolute bottom-0 border-l pl-1 data text-[13px] leading-4 text-muted-foreground"
                style={{ left: i * column }}
              >
                {f.monthShort(d)}
                {d.slice(5, 7) === "01" && ` ${d.slice(0, 4)}`}
              </span>
            ))}
          </div>
          {firstLater && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onJump(firstLater);
              }}
              className="absolute right-0 bottom-0 cursor-pointer bg-background pl-2 data text-[13px] leading-4 link"
            >
              {t.later(later.length, f.monthShort(firstLater))}
            </button>
          )}
        </div>
      </div>
      <p className="pointer-events-none absolute top-0 right-0 bg-background/85 pl-1 data text-[13px] leading-4 text-muted-foreground max-sm:hidden">
        {all.length > 0 && t.busiest(max)}
      </p>
      {pointed !== null && (
        <span
          aria-hidden
          className="pointer-events-none absolute top-full z-30 mt-1 -translate-x-1/2 rounded-md bg-foreground px-2 py-0.5 data text-sm whitespace-nowrap text-background"
          style={{
            left: `clamp(70px, ${(pointed + 0.5) * column}px - var(--scrolled, 0px), 100% - 70px)`,
          }}
        >
          {label(pointed)}
        </span>
      )}
    </div>
  );
}
