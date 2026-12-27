import type { EventItem, Fame } from "@shared/types";
import { Star } from "lucide-react";
import { useState, type ComponentProps } from "react";
import { Dialog, DialogClose, DialogContent, DialogTitle, DialogTrigger } from "./ui/dialog";
import { useI18n } from "@/lib/i18n";
import type { Newness } from "@/lib/events";
import { cn } from "@/lib/utils";

export function NewChip({
  what,
  className,
  ...props
}: { what: Newness["what"] } & ComponentProps<"span">) {
  const { t } = useI18n();
  return (
    <span
      {...props}
      className={cn(
        "relative z-1 inline-block rounded-sm bg-new px-1.5 py-px align-middle text-xs font-semibold whitespace-nowrap text-new-foreground",
        className,
      )}
    >
      {what === "event" ? t.isNew : t.newSession}
    </span>
  );
}

/**
 * Put it inside the link or button that covers its row: it lies on top of it, so that pointing at
 * it explains it, and a click still opens the event.
 */
export function NewLabel({ is, className }: { is: Newness | null; className?: string }) {
  const { t, f } = useI18n();
  if (!is) return null;
  return (
    <NewChip
      what={is.what}
      title={t.newHelp[is.what](f.dayMonth(is.since))}
      className={className}
    />
  );
}

export function SoldOutLabel() {
  const { t } = useI18n();
  return (
    <span className="rounded-sm border border-current px-1.5 py-px text-xs font-semibold text-sold">
      {t.soldOut}
    </span>
  );
}

/** Not every event has a poster. Its space stays empty so the columns still line up. */
export function Poster({ event, className }: { event: EventItem; className?: string }) {
  const [failed, setFailed] = useState(false);
  if (!event.image || failed) return <div className={className} />;
  return (
    <img
      src={event.image}
      alt=""
      loading="lazy"
      decoding="async"
      onError={() => setFailed(true)}
      className={cn("object-cover", className)}
    />
  );
}

/** The poster in the event panel. A click shows it as large as the file and the screen allow. */
export function ZoomPoster({ event }: { event: EventItem }) {
  const { t } = useI18n();
  const [failed, setFailed] = useState(false);
  if (!event.image || failed) return null;
  return (
    <Dialog>
      <DialogTrigger
        aria-label={t.enlargePoster}
        className="mb-4 block w-fit max-w-[80%] cursor-zoom-in rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
      >
        <img
          src={event.image}
          alt=""
          onError={() => setFailed(true)}
          className="h-auto max-h-72 w-auto max-w-full rounded-sm object-contain"
        />
      </DialogTrigger>
      <DialogContent
        showCloseButton={false}
        className="block w-max max-w-[96vw]! rounded-sm bg-transparent p-0 ring-0"
      >
        <DialogTitle className="sr-only">{t.posterOf(event.title)}</DialogTitle>
        <DialogClose
          aria-label={t.close}
          className="block cursor-zoom-out rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        >
          <img
            src={event.image}
            alt={t.posterOf(event.title)}
            className="h-auto max-h-[94dvh] w-auto max-w-full rounded-sm"
          />
        </DialogClose>
      </DialogContent>
    </Dialog>
  );
}

export function FameStar({ level }: { level: Fame["level"] }) {
  return (
    <Star
      aria-hidden
      className={cn(
        "mt-[3px] size-4 shrink-0",
        level >= 2 ? "text-primary" : "text-muted-foreground",
      )}
      fill={level === 3 ? "currentColor" : "none"}
    />
  );
}

/** The best known person or work in an event, and what Wikipedia calls them. */
export function FameLine({ event }: { event: EventItem }) {
  const { t, lang } = useI18n();
  const best = event.known[0];
  if (!best) return null;
  return (
    <p className="mt-0.5 flex items-start gap-1.5 text-muted-foreground">
      <FameStar level={best.level} />
      <span className="line-clamp-3 md:line-clamp-2">
        <span className={cn(best.level >= 2 && "font-medium text-foreground")}>
          {t.fame[best.level]}
        </span>
        : {best.name}
        {best.what[lang] && `, ${best.what[lang]}`}
      </span>
    </p>
  );
}
