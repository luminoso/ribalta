import { Bell, BellRing } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import type { Filters } from "@/lib/events";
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

const describe = (f: { categories: string[]; cities: string[]; venues: string[] }) =>
  [...f.categories, ...f.cities, ...f.venues].join(", ");

export function NotifyButton({ filters }: { filters: Filters }) {
  const [state, setState] = useState<PushState | null>(null);
  const [saved, setSaved] = useState(() => readPrefs().push);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void pushState().then(setState);
  }, []);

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
      toast.error("Não foi possível guardar. Tente outra vez dentro de momentos.");
    } finally {
      setBusy(false);
    }
  };
  const turnOn = () =>
    act(() => subscribe(wanted), "Vai receber um aviso quando houver novidades.");

  return (
    <Popover>
      <PopoverTrigger render={<Button variant={state === "on" ? "outline" : "default"} />}>
        {state === "on" ? <BellRing /> : <Bell />}
        <span className="max-sm:sr-only">
          {state === "on" ? "Avisos ativos" : "Receber avisos"}
        </span>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 max-w-[calc(100vw-2rem)] gap-3 p-4 text-[15px]">
        <PopoverTitle className="text-base font-semibold">Avisos de novos eventos</PopoverTitle>
        {state === "unsupported" && (
          <PopoverDescription>
            Este browser não permite avisos nesta página. Pode seguir as novidades pelo{" "}
            <a href="/feed.xml" className="link">
              feed Atom
            </a>
            .
          </PopoverDescription>
        )}
        {state === "ios" && (
          <PopoverDescription>
            No iPhone e no iPad, primeiro adicione esta página ao ecrã principal (Partilhar,
            Adicionar ao ecrã principal) e abra-a a partir daí.
          </PopoverDescription>
        )}
        {state === "denied" && (
          <PopoverDescription>
            Os avisos estão bloqueados para este site. Autorize-os nas definições do browser e
            recarregue a página.
          </PopoverDescription>
        )}
        {state === "off" && (
          <>
            <PopoverDescription>
              No máximo um aviso por dia, só quando aparecem eventos novos.{" "}
              {now
                ? `Os seus filtros aplicam-se: ${now}.`
                : "Para receber só alguns, escolha primeiro os filtros na página."}
            </PopoverDescription>
            <Button onClick={turnOn} disabled={busy}>
              Ativar avisos
            </Button>
          </>
        )}
        {state === "on" && (
          <>
            <PopoverDescription>
              {before ? `Recebe avisos de: ${before}.` : "Recebe avisos de todos os eventos novos."}
            </PopoverDescription>
            {now !== before && (
              <Button onClick={turnOn} disabled={busy}>
                {now ? "Usar os filtros atuais" : "Receber todos"}
              </Button>
            )}
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => act(unsubscribe, "Deixou de receber avisos.")}
            >
              Desativar avisos
            </Button>
          </>
        )}
      </PopoverContent>
    </Popover>
  );
}
