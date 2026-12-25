import type { EventItem } from "@shared/types";
import { ExternalLink } from "lucide-react";
import { isNew } from "@/lib/events";
import { price, sessionText } from "@/lib/format";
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
  const wide = matchMedia("(min-width: 640px)").matches;
  const cost = e && price(e);
  return (
    <Sheet open={open} onOpenChange={(next) => !next && onClose()}>
      <SheetContent
        side={wide ? "right" : "bottom"}
        closeLabel="Fechar"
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
                <dt>Quando</dt>
                <dd>
                  <ul>
                    {e.sessions
                      .filter((s) => (s.end ?? s.start).slice(0, 10) >= now)
                      .map((s) => (
                        <li key={s.start}>
                          {sessionText(s)}
                          {s.room && s.room !== e.venue && (
                            <span className="text-muted-foreground">, {s.room}</span>
                          )}
                        </li>
                      ))}
                  </ul>
                </dd>
                <dt>Onde</dt>
                <dd>
                  {e.venue}
                  {e.city && !e.venue.includes(e.city) && `, ${e.city}`}
                </dd>
                <dt>Categoria</dt>
                <dd>{e.category}</dd>
                {cost && (
                  <>
                    <dt>Preço</dt>
                    <dd>{cost}</dd>
                  </>
                )}
                <dt>Fonte</dt>
                <dd>{e.sources.join(", ")}</dd>
              </dl>
              {e.description ? (
                <div className="mt-4 max-w-[65ch] whitespace-pre-line">{e.description}</div>
              ) : (
                <p className="mt-4 text-muted-foreground">
                  A fonte não publica uma descrição deste evento.
                </p>
              )}
            </div>
            <div className="border-t p-4">
              <a
                href={e.url}
                target="_blank"
                rel="noreferrer"
                className={buttonVariants({ className: "h-11 w-full text-base" })}
              >
                {e.status === "sold_out" ? "Ver página do evento" : "Bilhetes e informações"}
                <ExternalLink aria-hidden />
                <span className="sr-only">(abre noutro separador)</span>
              </a>
            </div>
          </>
        ) : (
          <div className="p-5">
            <SheetTitle className="text-xl font-bold">Este evento já não está na lista</SheetTitle>
            <p className="mt-2 text-muted-foreground">
              Pode já ter acontecido ou ter sido retirado pela sala.
            </p>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
