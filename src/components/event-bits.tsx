import type { EventItem } from "@shared/types";
import { Star } from "lucide-react";
import { useState } from "react";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export function NewLabel() {
  const { t } = useI18n();
  return (
    <span className="rounded-sm bg-new px-1.5 py-px text-xs font-semibold text-new-foreground">
      {t.isNew}
    </span>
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

/** The best known person or work in an event, and what Wikipedia calls them. */
export function FameLine({ event }: { event: EventItem }) {
  const { t, lang } = useI18n();
  const best = event.known[0];
  if (!best) return null;
  return (
    <p className="mt-0.5 flex items-start gap-1.5 text-muted-foreground">
      <Star
        aria-hidden
        className={cn("mt-[3px] size-4 shrink-0", best.level >= 2 && "text-primary")}
        fill={best.level === 3 ? "currentColor" : "none"}
      />
      <span className="line-clamp-2">
        <span className={cn(best.level >= 2 && "font-medium text-foreground")}>
          {t.fame[best.level]}
        </span>
        : {best.name}
        {best.what[lang] && `, ${best.what[lang]}`}
      </span>
    </p>
  );
}
