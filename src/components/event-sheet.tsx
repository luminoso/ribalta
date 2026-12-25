import type { EventItem } from "@shared/types";
import { ExternalLink } from "lucide-react";
import { isNew } from "@/lib/events";
import { useI18n } from "@/lib/i18n";
import { NewLabel, Poster, SoldOutLabel } from "./event-bits";
import { buttonVariants } from "./ui/button";
import { Sheet, SheetContent, SheetTitle } from "./ui/sheet";

export function EventSheet({
  event: e,
  open,
  now,
  onClose,
}: {
  event: EventItem | undefined;
  open: boolean;
  now: string;
  onClose: () => void;
}) {
  const { t, f, category } = useI18n();
  const wide = matchMedia("(min-width: 640px)").matches;
  const cost = e && f.price(e);
  return (
    <Sheet open={open} onOpenChange={(next) => !next && onClose()}>
      <SheetContent
        side={wide ? "right" : "bottom"}
        closeLabel={t.close}
        className="gap-0 text-[15px] max-sm:max-h-[88dvh]! max-sm:rounded-t-lg sm:max-w-md!"
      >
        {e ? (
          <>
            <div className="min-h-0 flex-1 overflow-y-auto px-5 pt-5 pb-6">
              {e.image && (
                <Poster
                  key={e.id}
                  event={e}
                  className="mb-4 h-auto max-h-72 w-auto max-w-[80%] rounded-sm object-contain"
                />
              )}
              <SheetTitle className="text-2xl leading-tight font-bold text-balance">
                {e.title}
              </SheetTitle>
              {e.subtitle && <p className="mt-1 text-lg text-muted-foreground">{e.subtitle}</p>}
              <p className="mt-2 flex flex-wrap items-center gap-2 empty:hidden">
                {isNew(e, now) && <NewLabel />}
                {e.status === "sold_out" && <SoldOutLabel />}
              </p>
              <dl className="mt-4 grid grid-cols-[5.5rem_1fr] gap-y-2 border-y py-4 [&_dt]:text-muted-foreground">
                <dt>{t.whenLabel}</dt>
                <dd>
                  <ul>
                    {e.sessions
                      .filter((s) => (s.end ?? s.start).slice(0, 10) >= now)
                      .map((s) => (
                        <li key={s.start}>
                          {f.sessionText(s)}
                          {s.room && s.room !== e.venue && (
                            <span className="text-muted-foreground">, {s.room}</span>
                          )}
                        </li>
                      ))}
                  </ul>
                </dd>
                <dt>{t.where}</dt>
                <dd>
                  {e.venue}
                  {e.city && !e.venue.includes(e.city) && `, ${e.city}`}
                </dd>
                <dt>{t.category}</dt>
                <dd>{category(e.category)}</dd>
                {cost && (
                  <>
                    <dt>{t.price}</dt>
                    <dd>{cost}</dd>
                  </>
                )}
                <dt>{t.source}</dt>
                <dd>{e.sources.join(", ")}</dd>
              </dl>
              {e.description ? (
                <div lang="pt-PT" className="mt-4 max-w-[65ch] whitespace-pre-line">
                  {e.description}
                </div>
              ) : (
                <p className="mt-4 text-muted-foreground">{t.noDescription}</p>
              )}
            </div>
            <div className="border-t p-4">
              <a
                href={e.url}
                target="_blank"
                rel="noreferrer"
                className={buttonVariants({ className: "h-11 w-full text-base" })}
              >
                {e.status === "sold_out" ? t.eventPage : t.tickets}
                <ExternalLink aria-hidden />
                <span className="sr-only">{t.newTab}</span>
              </a>
            </div>
          </>
        ) : (
          <div className="p-5">
            <SheetTitle className="text-xl font-bold">{t.gone}</SheetTitle>
            <p className="mt-2 text-muted-foreground">{t.goneHelp}</p>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
