import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { addDays, isWeekend, type Entry } from "@/lib/events";
import { monthShort, plural, shortDate } from "@/lib/format";
import { cn } from "@/lib/utils";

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
  const scroller = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [hover, setHover] = useState<number | null>(null);
  const [cursor, setCursor] = useState<number | null>(null);

  useEffect(() => {
    const el = scroller.current!;
    const observer = new ResizeObserver(() => setWidth(el.clientWidth));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const { days, totals, later, max } = useMemo(() => {
    const totals = tally(all);
    // One event half a year after the rest would squeeze everything else, so it is only counted.
    const dates = [...totals.keys()];
    const gap = dates.findIndex((d, i) => i > 0 && d > addDays(dates[i - 1]!, MAX_GAP_DAYS));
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
      el.scrollTo({ left: x - width / 4, behavior: "smooth" });
    }
  }, [currentIndex, column, total, width, hover]);

  const label = (i: number) => {
    const n = counts.get(days[i]!) ?? 0;
    return `${shortDate(days[i]!)}: ${n === 0 ? "sem eventos" : plural(n, "evento", "eventos")}`;
  };
  const indexAt = (e: PointerEvent) => {
    const box = e.currentTarget.getBoundingClientRect();
    return Math.min(days.length - 1, Math.max(0, Math.floor((e.clientX - box.left) / column)));
  };

  const onKeyDown = (e: KeyboardEvent) => {
    const at = cursor ?? Math.max(0, currentIndex);
    const steps: Record<string, number> = {
      ArrowRight: at + 1,
      ArrowUp: at + 1,
      ArrowLeft: at - 1,
      ArrowDown: at - 1,
      PageDown: at + 30,
      PageUp: at - 30,
      Home: 0,
      End: days.length - 1,
    };
    if (e.key === "Enter" || e.key === " ") onJump(days[at]!);
    else if (e.key in steps) {
      const next = Math.min(days.length - 1, Math.max(0, steps[e.key]!));
      setCursor(next);
      const el = scroller.current!;
      const x = next * column;
      if (x < el.scrollLeft || x > el.scrollLeft + width - 20) el.scrollLeft = x - width / 2;
    } else return;
    e.preventDefault();
  };

  const months = days.flatMap((d, i) => (i === 0 || d.endsWith("-01") ? [{ d, i }] : []));
  const labelled = months.filter((m, k) => {
    const next = months[k + 1]?.i ?? days.length;
    return (next - m.i) * column >= 26;
  });
  const barWidth = column > 4 ? column - 1.5 : column - 0.75;
  const share = (n: number) => (n / max) * 100;

  return (
    <div className="relative">
      <div
        ref={scroller}
        className="overflow-x-auto overflow-y-hidden rounded-sm [scrollbar-width:none]"
      >
        <div className="relative" style={{ width: total }}>
          <div
            role="slider"
            tabIndex={0}
            aria-label="Eventos por dia. Setas para escolher o dia, Enter para ir para lá"
            aria-valuemin={0}
            aria-valuemax={days.length - 1}
            aria-valuenow={cursor ?? Math.max(0, currentIndex)}
            aria-valuetext={label(cursor ?? Math.max(0, currentIndex))}
            className="relative h-[72px] cursor-pointer select-none sm:h-[88px]"
            style={{ width: total }}
            onPointerMove={(e) => e.pointerType === "mouse" && setHover(indexAt(e))}
            onPointerLeave={() => setHover(null)}
            onClick={(e) => {
              const box = e.currentTarget.getBoundingClientRect();
              const i = Math.floor((e.clientX - box.left) / column);
              const day = days[Math.min(days.length - 1, Math.max(0, i))]!;
              setCursor(null);
              onJump(day);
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
                className="data absolute bottom-0 border-l pl-1 text-[13px] leading-4 text-muted-foreground"
                style={{ left: i * column }}
              >
                {monthShort(d)}
                {d.slice(5, 7) === "01" && ` ${d.slice(0, 4)}`}
              </span>
            ))}
          </div>
          {later.length > 0 && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onJump(later[0]!);
              }}
              className="data link absolute right-0 bottom-0 cursor-pointer bg-background pl-2 text-[13px] leading-4"
            >
              e {plural(later.length, "dia", "dias")} a partir de {monthShort(later[0]!)}
            </button>
          )}
        </div>
      </div>
      <p className="data pointer-events-none absolute top-0 right-0 max-sm:hidden bg-background/85 pl-1 text-[13px] leading-4 text-muted-foreground">
        o dia mais cheio tem {plural(max, "evento", "eventos")}
      </p>
      {pointed !== null && (
        <span
          aria-hidden
          className="data pointer-events-none absolute top-full z-30 mt-1 -translate-x-1/2 rounded-md bg-foreground px-2 py-0.5 text-sm whitespace-nowrap text-background"
          style={{
            left: Math.min(
              width - 70,
              Math.max(70, (pointed + 0.5) * column - (scroller.current?.scrollLeft ?? 0)),
            ),
          }}
        >
          {label(pointed)}
        </span>
      )}
    </div>
  );
}
