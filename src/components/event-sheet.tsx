import type { EventItem } from "@shared/types";
import { ExternalLink } from "lucide-react";
import { newness } from "@/lib/events";
import { useI18n } from "@/lib/i18n";
import { NewLabel, SoldOutLabel, ZoomPoster } from "./event-bits";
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
  const { t, f, lang, category } = useI18n();
  const wide = matchMedia("(min-width: 640px)").matches;
  const cost = e && f.price(e);
  const coming = (e?.sessions ?? [])
    .filter((s) => (s.end ?? s.start).slice(0, 10) >= now)
    .map((session) => ({ session, fresh: e ? newness(e, [session], now) : null }));
  // Sessions that were added say so on their own line.
  const isNew = coming.find((c) => c.fresh?.what === "event")?.fresh;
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
              {e.image && <ZoomPoster key={e.id} event={e} />}
              <SheetTitle className="text-2xl leading-tight font-bold text-balance">
                {e.title}
              </SheetTitle>
              {e.subtitle && <p className="mt-1 text-lg text-muted-foreground">{e.subtitle}</p>}
              <p className="mt-2 flex flex-wrap items-center gap-2 empty:hidden">
                {isNew && <NewLabel is={isNew} />}
                {e.status === "sold_out" && <SoldOutLabel />}
              </p>
              {isNew && (
                <p className="mt-1 text-sm text-muted-foreground">
                  {t.newHelp.event(f.dayMonth(isNew.since))}
                </p>
              )}
              <dl className="mt-4 grid grid-cols-[5.5rem_1fr] gap-y-2 border-y py-4 [&_dt]:text-muted-foreground">
                <dt>{t.whenLabel}</dt>
                <dd>
                  <ul>
                    {coming.map(({ session: s, fresh }) => (
                      <li key={s.start}>
                        {f.sessionText(s)}
                        {s.room && s.room !== e.venue && (
                          <span className="text-muted-foreground">, {s.room}</span>
                        )}
                        {fresh?.what === "session" && (
                          <>
                            {" "}
                            <NewLabel is={fresh} />
                            <span className="block text-sm text-muted-foreground">
                              {t.newHelp.session(f.dayMonth(fresh.since))}
                            </span>
                          </>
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
                {e.known.length > 0 && (
                  <>
                    <dt>{t.who}</dt>
                    <dd>
                      <ul className="grid gap-2">
                        {e.known.map((k) => (
                          <li key={k.name}>
                            <a href={k.url[lang]} target="_blank" rel="noreferrer" className="link">
                              {k.name}
                            </a>
                            {k.what[lang] && `, ${k.what[lang]}`}
                            <span className="block text-sm text-muted-foreground">
                              {t.fame[k.level]}. {t.proof(k.languages, k.views)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </dd>
                  </>
                )}
                <dt>{t.source}</dt>
                <dd>{e.sources.join(", ")}</dd>
              </dl>
              {e.brief.en !== e.brief.pt && e.brief[lang] && (
                <p className="mt-4 max-w-[65ch] text-lg leading-snug">{e.brief[lang]}</p>
              )}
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
