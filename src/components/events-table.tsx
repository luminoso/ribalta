import { Link } from "@tanstack/react-router";
import { ArrowDown, ArrowUp } from "lucide-react";
import { isWeekend, newness, type Entry } from "@/lib/events";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { NewLabel, SoldOutLabel } from "./event-bits";

type SortKey = "day" | "title" | "category" | "venue" | "price";
export interface Sort {
  key: SortKey;
  down: boolean;
}

const COLUMNS: {
  key: SortKey;
  label: "date" | "event" | "category" | "venue" | "price";
  className?: string;
}[] = [
  { key: "day", label: "date" },
  { key: "title", label: "event" },
  { key: "category", label: "category", className: "max-md:hidden" },
  { key: "venue", label: "venue", className: "max-md:hidden" },
  { key: "price", label: "price", className: "text-right" },
];

function sorted(entries: Entry[], { key, down }: Sort, category: (c: string) => string): Entry[] {
  // Entries arrive in date order and the sort is stable, so ties stay in date order.
  const text = (e: Entry) =>
    key === "day" || key === "price"
      ? e.day
      : key === "category"
        ? category(e.event.category)
        : e.event[key];
  const value = (e: Entry) => (e.event.price === null ? Infinity : Number(e.event.price));
  const compare =
    key === "price"
      ? (a: Entry, b: Entry) => (value(a) === value(b) ? 0 : value(a) - value(b))
      : (a: Entry, b: Entry) => text(a).localeCompare(text(b), "pt");
  return [...entries].sort((a, b) => (down ? -1 : 1) * compare(a, b));
}

export function EventsTable({
  entries,
  now,
  sort,
  onSort,
}: {
  entries: Entry[];
  now: string;
  sort: Sort;
  onSort: (sort: Sort) => void;
}) {
  const { t, f, category } = useI18n();
  return (
    <table className="w-full border-separate border-spacing-0 text-left">
      <thead>
        <tr>
          {COLUMNS.map((c) => {
            const on = sort.key === c.key;
            return (
              <th
                key={c.key}
                scope="col"
                aria-sort={on ? (sort.down ? "descending" : "ascending") : "none"}
                className={cn(
                  "sticky top-(--sticky-top) z-10 border-b bg-background pt-3 pb-1.5 font-semibold first:pl-2 last:pr-2 sm:first:pl-4 sm:last:pr-4",
                  c.className,
                )}
              >
                <button
                  type="button"
                  onClick={() => onSort({ key: c.key, down: on && !sort.down })}
                  className={cn(
                    "inline-flex cursor-pointer items-center gap-1 rounded-sm py-1 hover:text-primary",
                    !on && "text-muted-foreground",
                  )}
                >
                  {t[c.label]}
                  {on &&
                    (sort.down ? <ArrowDown className="size-4" /> : <ArrowUp className="size-4" />)}
                </button>
              </th>
            );
          })}
        </tr>
      </thead>
      <tbody>
        {sorted(entries, sort, category).map(({ day, event: e, session }) => {
          const soldOut = e.status === "sold_out";
          return (
            <tr
              key={`${e.id}-${session.start}`}
              data-day={day}
              className={cn(
                "group relative scroll-mt-(--day-scroll) [&>td]:border-b [&>td]:py-2 [&>td]:pr-4 [&>td]:align-top",
                "[&>td:first-child]:pl-2 sm:[&>td:first-child]:pl-4 [&>td:last-child]:pr-2 sm:[&>td:last-child]:pr-4",
                isWeekend(day) && "bg-sand",
              )}
            >
              <td className="data text-[15px] whitespace-nowrap">
                {day === now ? t.today : f.shortDate(day)}
                <span className="text-muted-foreground max-sm:block sm:ml-2">
                  {session.end ? t.until(f.dayMonth(session.end)) : session.start.slice(11)}
                </span>
              </td>
              <td className="min-w-0">
                <Link
                  to="/"
                  search={(s) => ({ ...s, event: e.id })}
                  resetScroll={false}
                  state={{ opened: true }}
                  className={cn(
                    "font-semibold group-hover:underline after:absolute after:inset-0",
                    soldOut && "text-muted-foreground",
                  )}
                >
                  {e.title} <NewLabel is={newness(e, [session], now)} />
                </Link>
                <span className="block text-sm text-muted-foreground md:hidden">
                  {e.venue} · {category(e.category)}
                </span>
              </td>
              <td className="data text-[15px] text-muted-foreground max-md:hidden">
                {category(e.category)}
              </td>
              <td className="text-muted-foreground max-md:hidden">
                {e.venue}
                {e.city && !e.venue.includes(e.city) && `, ${e.city}`}
              </td>
              <td className="text-right data text-[15px] whitespace-nowrap">
                {soldOut ? <SoldOutLabel /> : f.price(e)}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
