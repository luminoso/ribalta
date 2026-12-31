import { Link } from "@tanstack/react-router";
import { groupBy, groupByDay, isWeekend, newness, type Entry } from "@/lib/events";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { FameLine, NewLabel, Poster, SoldOutLabel } from "./event-bits";

function Row({ entry: { event: e, session }, now }: { entry: Entry; now: string }) {
  const { t, f, lang, category } = useI18n();
  const brief = e.brief[lang];
  const soldOut = e.status === "sold_out";
  const cost = f.price(e);
  const when = session.end ? t.until(f.dayMonth(session.end)) : session.start.slice(11);
  return (
    <li className="group relative grid grid-cols-[1fr_auto] items-start gap-x-3 rounded-md px-2 py-2.5 hover:bg-foreground/[0.045] md:grid-cols-[4.5rem_minmax(0,1fr)_7rem_7.5rem_3rem] md:items-center md:gap-x-5">
      <span className="data text-[15px] font-medium whitespace-nowrap max-md:hidden">{when}</span>
      <div className="min-w-0">
        <p className="data text-[15px] leading-tight font-medium empty:hidden md:hidden">{when}</p>
        <h3 className="text-[17px] leading-snug font-semibold">
          <Link
            to="/"
            search={(s) => ({ ...s, event: e.id })}
            resetScroll={false}
            state={{ opened: true }}
            className={cn(
              "after:absolute after:inset-0 after:rounded-md focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-primary",
              soldOut && "text-muted-foreground",
            )}
          >
            {e.title} <NewLabel is={newness(e, [session], now)} />
          </Link>
        </h3>
        {e.subtitle && <p className="truncate text-muted-foreground">{e.subtitle}</p>}
        <p className="text-muted-foreground">
          {e.venue}
          {e.city && !e.venue.includes(e.city) && `, ${e.city}`}
        </p>
        {brief && (
          <p
            lang={e.brief.en === e.brief.pt ? "pt-PT" : undefined}
            className="mt-0.5 line-clamp-3 max-w-[75ch] md:line-clamp-2"
          >
            {brief}
          </p>
        )}
        <FameLine event={e} />
        <p className="mt-0.5 flex flex-wrap items-center gap-x-2 data text-[15px] md:hidden">
          <span className="text-muted-foreground">{category(e.category)}</span>
          {soldOut ? <SoldOutLabel /> : cost && <span>{cost}</span>}
        </p>
      </div>
      <span className="data text-[15px] text-muted-foreground max-md:hidden">
        {category(e.category)}
      </span>
      <span className="text-right data text-[15px] max-md:hidden">
        {soldOut ? <SoldOutLabel /> : cost}
      </span>
      <Poster
        event={e}
        className="h-16 w-12 rounded-sm saturate-[0.4] transition-[filter] duration-200 group-hover:saturate-100"
      />
    </li>
  );
}

export function Timeline({ entries, now }: { entries: Entry[]; now: string }) {
  const { t, f } = useI18n();
  const months = groupBy(groupByDay(entries), (d) => d.day.slice(0, 7));
  return (
    <div>
      {months.map(([month, days]) => (
        <section key={month} aria-label={f.monthLong(`${month}-01`)}>
          <h2 className="sticky top-(--sticky-top) z-10 border-b bg-background pt-4 pb-1.5 text-lg font-bold first-letter:uppercase">
            {f.monthLong(`${month}-01`)}
          </h2>
          <ol>
            {days.map(({ day, entries }) => (
              <li
                key={day}
                data-day={day}
                className={cn(
                  "grid scroll-mt-(--day-scroll) grid-cols-[2.75rem_1fr] gap-x-1 border-b px-2 py-1.5 sm:grid-cols-[4rem_1fr] sm:gap-x-4 sm:px-4",
                  isWeekend(day) && "bg-sand",
                )}
              >
                <div className="pt-2" aria-hidden>
                  <span className="block font-day text-4xl leading-[0.85] font-bold sm:text-[44px]">
                    {Number(day.slice(8))}
                  </span>
                  <span className="mt-1 block data text-base leading-tight text-muted-foreground">
                    {day === now ? t.today : f.weekdayShort(day)}
                  </span>
                </div>
                <span className="sr-only">{f.fullDate(day)}</span>
                <ul className="col-start-2 row-start-1 min-w-0">
                  {entries.map((entry) => (
                    <Row key={`${entry.event.id}-${entry.session.start}`} entry={entry} now={now} />
                  ))}
                </ul>
              </li>
            ))}
          </ol>
        </section>
      ))}
    </div>
  );
}
