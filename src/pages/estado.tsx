import type { ChangeKind, PublicStatus } from "@shared/types";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { CircleCheck, CirclePause, CircleX, Clock } from "lucide-react";
import { useEffect } from "react";
import { BarList, HistoryStrip } from "@/components/charts";
import { SiteFooter, SiteHeader } from "@/components/site-header";
import { api } from "@/lib/api";
import { ago, dateTime, monthLong, plural } from "@/lib/format";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/estado")({ component: StatusPage });

const KINDS: Record<ChangeKind, string> = {
  new: "Novo",
  returned: "De volta",
  soldOut: "Esgotou",
  onSale: "Tem bilhetes",
  moved: "Mudou de data",
  gone: "Retirado",
};

function State({ source: s }: { source: PublicStatus["sources"][number] }) {
  const [Icon, label, color] = s.paused
    ? [CirclePause, "Em pausa", "text-muted-foreground"]
    : s.ok === null
      ? [Clock, "Por ler", "text-muted-foreground"]
      : s.ok
        ? [CircleCheck, "A funcionar", "text-ok"]
        : [CircleX, "Última leitura falhou", "text-destructive"];
  return (
    <span className={cn("inline-flex items-center gap-1.5 font-medium", color)}>
      <Icon className="size-4 shrink-0" aria-hidden />
      {label}
    </span>
  );
}

const strip = (s: PublicStatus["sources"][number]) => (
  <HistoryStrip
    history={s.history.map((h) => ({ ...h, title: dateTime(h.at) }))}
    labels={{
      ok: (n) => plural(n, "evento", "eventos"),
      failed: "falhas",
      summary: "Leituras",
    }}
  />
);

function StatusPage() {
  const { data, error } = useQuery({
    queryKey: ["status"],
    queryFn: () => api<PublicStatus>("/status"),
    refetchInterval: 60_000,
  });
  useEffect(() => {
    document.title = "Estado das fontes, Eventos em Aveiro";
    void api("/visit", "POST").catch(() => {});
    return () => {
      document.title = "Eventos em Aveiro";
    };
  }, []);

  const failing = data?.sources.filter((s) => !s.paused && s.ok === false).length ?? 0;
  const lastRead = data?.sources
    .map((s) => s.lastSuccess ?? "")
    .sort()
    .at(-1);

  return (
    <>
      <SiteHeader />
      <main className="shell pt-6">
        <h1 className="text-3xl font-bold">Estado das fontes</h1>
        {error && (
          <p className="mt-2 text-destructive">
            Não foi possível carregar o estado. Tente recarregar a página.
          </p>
        )}
        {data && (
          <>
            <p className="mt-2 max-w-[65ch] text-lg text-muted-foreground">
              {failing === 0
                ? "Todas as fontes ativas foram lidas sem erros."
                : `${plural(failing, "fonte falhou", "fontes falharam")} na última leitura. Os eventos já conhecidos continuam na lista.`}{" "}
              {lastRead && `Última leitura ${ago(lastRead)}.`}{" "}
              {data.running
                ? "Há uma leitura a decorrer."
                : data.nextRun && `A próxima é ${dateTime(data.nextRun)}.`}
            </p>

            <div className="mt-8">
              <table className="w-full text-left [&_td]:border-t [&_td]:py-3 [&_td]:pr-4 md:[&_td]:pr-6 [&_td]:align-top [&_th]:pr-6 [&_th]:pb-2 [&_th]:font-semibold">
                <thead>
                  <tr>
                    <th scope="col">Fonte</th>
                    <th scope="col" className="max-md:hidden">
                      Estado
                    </th>
                    <th scope="col">Última leitura</th>
                    <th scope="col" className="max-md:hidden">
                      Última mudança
                    </th>
                    <th scope="col" className="text-right">
                      Eventos
                    </th>
                    <th scope="col" className="max-md:hidden">
                      Leituras recentes
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {data.sources.map((s) => (
                    <tr key={s.id}>
                      <td>
                        <a href={s.url} target="_blank" rel="noreferrer" className="link">
                          {s.name}
                        </a>
                        <div className="mt-1 grid gap-2 md:hidden">
                          <State source={s} />
                          {s.lastChange && (
                            <span className="data text-muted-foreground">
                              Mudou {ago(s.lastChange)}
                            </span>
                          )}
                          <div>
                            <span className="data text-sm text-muted-foreground">
                              Leituras recentes
                            </span>
                            {strip(s)}
                          </div>
                        </div>
                      </td>
                      <td className="max-md:hidden">
                        <State source={s} />
                      </td>
                      <td className="data text-[15px]">
                        {s.lastChecked ? ago(s.lastChecked) : "nunca"}
                      </td>
                      <td className="data text-[15px] max-md:hidden">
                        {s.lastChange ? ago(s.lastChange) : "nenhuma"}
                      </td>
                      <td className="data text-right text-[15px]">{s.upcoming}</td>
                      <td className="max-md:hidden">{strip(s)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="mt-12 grid gap-12 md:grid-cols-2">
              <section>
                <h2 className="mb-3 text-xl font-bold">Eventos por mês</h2>
                <BarList
                  items={data.byMonth.map((m) => ({
                    label: monthLong(`${m.month}-01`),
                    value: m.count,
                  }))}
                />
              </section>
              <section>
                <h2 className="mb-3 text-xl font-bold">Eventos por categoria</h2>
                <BarList items={data.byCategory.map((c) => ({ label: c.name, value: c.count }))} />
              </section>
            </div>

            <section className="mt-12">
              <h2 className="text-xl font-bold">Mudanças recentes</h2>
              {data.changes.length === 0 ? (
                <p className="mt-2 max-w-[60ch] text-muted-foreground">
                  Ainda não houve mudanças desde a primeira leitura. Eventos novos, esgotados ou
                  retirados aparecem aqui.
                </p>
              ) : (
                <ol className="mt-3">
                  {data.changes.map((c, i) => (
                    <li
                      key={i}
                      className="grid gap-x-6 border-t py-2 sm:grid-cols-[9rem_8rem_1fr_auto]"
                    >
                      <span className="data text-[15px] text-muted-foreground">
                        {dateTime(c.at)}
                      </span>
                      <span className={cn("font-medium", c.kind === "new" && "text-new")}>
                        {KINDS[c.kind]}
                      </span>
                      <span>{c.title}</span>
                      <span className="text-muted-foreground">{c.source}</span>
                    </li>
                  ))}
                </ol>
              )}
            </section>
          </>
        )}
      </main>
      <SiteFooter version={data?.version} />
    </>
  );
}
