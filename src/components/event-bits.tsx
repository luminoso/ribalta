import type { EventItem } from "@shared/types";
import { useState } from "react";
import { cn } from "@/lib/utils";

export function NewLabel() {
  return (
    <span className="rounded-sm bg-new px-1.5 py-px text-xs font-semibold text-new-foreground">
      Novo
    </span>
  );
}

export function SoldOutLabel() {
  return (
    <span className="rounded-sm border border-current px-1.5 py-px text-xs font-semibold text-sold">
      Esgotado
    </span>
  );
}

/** Posters come from the ticket sites, so any of them can be missing. */
export function Poster({ event, className }: { event: EventItem; className?: string }) {
  const [failed, setFailed] = useState(false);
  if (!event.image || failed) return <div className={cn("bg-muted", className)} />;
  return (
    <img
      src={event.image}
      alt=""
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={cn("bg-muted object-cover", className)}
    />
  );
}
