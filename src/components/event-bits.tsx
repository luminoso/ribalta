import type { EventItem } from "@shared/types";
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
