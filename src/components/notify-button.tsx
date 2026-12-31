import { Bell, BellRing } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import type { Filters } from "@/lib/events";
import { useI18n } from "@/lib/i18n";
import { readPrefs } from "@/lib/prefs";
import { pushState, subscribe, unsubscribe, type PushState } from "@/lib/push";
import { Button } from "./ui/button";
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverTitle,
  PopoverTrigger,
} from "./ui/popover";

export function NotifyButton({ filters }: { filters: Filters }) {
  const { t, lang, category } = useI18n();
  const [state, setState] = useState<PushState | null>(null);
  const [saved, setSaved] = useState(() => readPrefs().push);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void pushState().then(setState, () => setState("unsupported"));
  }, []);

  const describe = (f: { categories: string[]; cities: string[]; venues: string[] }) =>
    [...f.categories.map(category), ...f.cities, ...f.venues].join(", ");
  const wanted = {
    categories: filters.categories,
    cities: filters.cities,
    venues: filters.venues,
  };
  const now = describe(wanted);
  const before = saved ? describe(saved) : "";

  const act = async (work: () => Promise<PushState>, done: string) => {
    setBusy(true);
    try {
      const next = await work();
      setState(next);
      setSaved(readPrefs().push);
      if (next === (work === unsubscribe ? "off" : "on")) toast.success(done);
    } catch {
      toast.error(t.notifyFailed);
    } finally {
      setBusy(false);
    }
  };
  const turnOn = () => act(() => subscribe(wanted, lang), t.notifyStarted);

  return (
    <Popover>
      <PopoverTrigger render={<Button variant={state === "on" ? "outline" : "default"} />}>
        {state === "on" ? <BellRing /> : <Bell />}
        <span className="max-sm:sr-only">{state === "on" ? t.notifyOn : t.notify}</span>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 max-w-[calc(100vw-2rem)] gap-3 p-4 text-[15px]">
        <PopoverTitle className="text-base font-semibold">{t.notifyTitle}</PopoverTitle>
        {state === "unsupported" && (
          <PopoverDescription>
            {t.notifyUnsupported}{" "}
            <a href={lang === "en" ? "/feed.xml" : `/feed.xml?lang=${lang}`} className="link">
              {t.feed}
            </a>
            .
          </PopoverDescription>
        )}
        {state === "ios" && <PopoverDescription>{t.notifyIos}</PopoverDescription>}
        {state === "denied" && <PopoverDescription>{t.notifyDenied}</PopoverDescription>}
        {state === "off" && (
          <>
            <PopoverDescription>
              {t.notifyHelp} {now ? t.notifyFiltered(now) : t.notifyAll}
            </PopoverDescription>
            <Button onClick={() => void turnOn()} disabled={busy}>
              {t.notifyStart}
            </Button>
          </>
        )}
        {state === "on" && (
          <>
            <PopoverDescription>{t.notifyCurrent(before)}</PopoverDescription>
            {now !== before && (
              <Button onClick={() => void turnOn()} disabled={busy}>
                {now ? t.notifyUseFilters : t.notifyUseAll}
              </Button>
            )}
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => void act(unsubscribe, t.notifyStopped)}
            >
              {t.notifyStop}
            </Button>
          </>
        )}
      </PopoverContent>
    </Popover>
  );
}
