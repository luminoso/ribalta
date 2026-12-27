import type { Fame, PublicStatus } from "@shared/types";
import { AUTHOR, AUTHOR_SITE, REPO_URL } from "@shared/project";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { FameStar, NewChip, SoldOutLabel } from "@/components/event-bits";
import { SiteFooter, SiteHeader } from "@/components/site-header";
import { api } from "@/lib/api";
import { useI18n, usePageTitle } from "@/lib/i18n";
import { SITE } from "@/lib/site";
import { GOATCOUNTER, useVisit } from "@/lib/visit";

export const Route = createFileRoute("/about")({ component: AboutPage });

const { name, area, owner } = SITE;
const out = (href: string, text: string) => (
  <a href={href} target="_blank" rel="noreferrer" className="link">
    {text}
  </a>
);
const author = out(`https://${AUTHOR_SITE}`, AUTHOR_SITE);
const status = (text: string) => (
  <Link to="/status" className="link">
    {text}
  </Link>
);

// Here and not in i18n.tsx, so that only readers of this page download it.
const en = {
  title: `About ${name}`,
  intro: `${name} puts the events coming up${area && ` in and around ${area}`} on one page, so you do not have to check each venue's site.`,
  from: "Where the events come from",
  fromText: (sources: number | undefined) => [
    <>
      Once a day, a program reads{" "}
      {sources ? `the programme pages of ${sources} sources` : "the venues' programme pages"} and
      keeps what it finds. {status("Source status")} lists them all, and says when each was last
      read. A show found on a venue's own site and on a ticket site appears once.
    </>,
    <>
      The titles, dates and prices are the source's own, but a program can misread them. Check the
      official page before you buy a ticket or leave home. Nothing is sold here: the button on each
      event takes you to the page it came from.
    </>,
    <>
      The sentence under a title comes from the venue's text. An AI model may have rewritten it, in
      English and in Portuguese.
    </>,
  ],
  stars: "What the stars mean",
  starsIntro:
    "A star means that somebody in the event, or the play or film itself, has a page on Wikipedia. The kind of star says how well known they are.",
  star: {
    3: "The page exists in 10 languages or more, and its Portuguese and English versions together get 500 views a month or more.",
    2: "Only one of those two is true.",
    1: "There is a page, but neither is true.",
  },
  noStar: "No star",
  noStarText: "Nobody was found. Many good local bands and comedians have no page.",
  starsNote:
    "Stars measure fame, not quality. Two people with the same name can be mixed up, so open the event to see who was found.",
  labels: "What the labels mean",
  isNew: "The event was found in the last 7 days.",
  newSession:
    "A date was added in the last 7 days to a show that was already here, often because the first one sold out.",
  soldOut: "The source says there are no tickets left.",
  gone: "An event disappears once it is over, or when its source has not listed it for four readings in a row.",
  follow: "Hearing about new events",
  followText: (
    <>
      "Get notified" on the{" "}
      <Link to="/" className="link">
        events page
      </Link>{" "}
      sends your browser at most one notification a day, only for the filters you chose. The{" "}
      <a href="/feed.xml" className="link">
        Atom feed
      </a>{" "}
      has every new event, for a feed reader.
    </>
  ),
  privacy: "Your privacy",
  privacyText: [
    "You need no account. One cookie remembers your filters, view, theme and language. If you turn notifications on, the address your browser gives for them is kept until you turn them off.",
    "Visits are counted with a code made from your address and browser. The code changes every day, so nobody can follow you from one day to the next. Posters are served from here, so a venue does not know you were looking until you open its page.",
  ],
  goatcounter: (host: string) => (
    <>
      Page views are also counted by {out("https://www.goatcounter.com", "GoatCounter")}, at {host}.
      It gets the page you opened, the site that brought you here and the size of your screen, but
      not your filters or searches. It also notes your browser, system, language and country. It
      uses no cookies, and its makers say it does not store your address.
    </>
  ),
  software: "Who is behind it",
  softwareText: (
    <>
      {owner === AUTHOR ? (
        <>
          This site is hosted by {author}, which also develops {out(REPO_URL, "Ribalta")}, the free
          software it is made with. Anybody can run it for their own area.
        </>
      ) : (
        <>
          {owner && `${owner} runs this site. `}
          It is made with {out(REPO_URL, "Ribalta")}, free software by {author} that anybody can run
          for their own area.
        </>
      )}{" "}
      "Ribalta" is Portuguese for footlights, the row of lamps along the front of a stage.
    </>
  ),
};

const pt: typeof en = {
  title: `Sobre ${name === "Ribalta" ? "a Ribalta" : name}`,
  intro: `${name === "Ribalta" ? "A Ribalta" : name} junta numa só página os próximos eventos${area && ` em ${area} e arredores`}, para não ter de ver o site de cada sala.`,
  from: "De onde vêm os eventos",
  fromText: (sources) => [
    <>
      Uma vez por dia, um programa lê{" "}
      {sources ? `as páginas de programação de ${sources} fontes` : "a programação das salas"} e
      guarda o que encontra. O {status("estado das fontes")} mostra-as todas e diz quando cada uma
      foi lida. Um espetáculo que está no site da sala e numa bilheteira aparece uma só vez.
    </>,
    <>
      Os títulos, as datas e os preços são os da fonte, mas um programa pode lê-los mal. Confirme na
      página oficial antes de comprar bilhete ou sair de casa. Aqui não se vende nada: o botão de
      cada evento leva à página de onde ele veio.
    </>,
    <>
      A frase por baixo do título vem do texto da sala. Pode ter sido reescrita por um modelo de IA,
      em português e em inglês.
    </>,
  ],
  stars: "O que significam as estrelas",
  starsIntro:
    "Uma estrela quer dizer que alguém no evento, ou a própria peça ou filme, tem página na Wikipédia. O tipo de estrela diz quão conhecido é.",
  star: {
    3: "A página existe em 10 línguas ou mais, e as versões portuguesa e inglesa têm, juntas, 500 visitas por mês ou mais.",
    2: "Só uma dessas duas condições se verifica.",
    1: "Há uma página, mas nenhuma das duas se verifica.",
  },
  noStar: "Sem estrela",
  noStarText: "Não foi encontrado ninguém. Muitas boas bandas locais e humoristas não têm página.",
  starsNote:
    "As estrelas medem a fama, não a qualidade. Duas pessoas com o mesmo nome podem ser confundidas: abra o evento para ver quem foi encontrado.",
  labels: "O que significam as etiquetas",
  isNew: "O evento foi encontrado nos últimos 7 dias.",
  newSession:
    "Nos últimos 7 dias foi acrescentada uma data a um espetáculo que já cá estava, muitas vezes porque a primeira esgotou.",
  soldOut: "A fonte diz que já não há bilhetes.",
  gone: "Um evento desaparece depois de acontecer, ou quando a fonte não o mostra em quatro leituras seguidas.",
  follow: "Saber dos eventos novos",
  followText: (
    <>
      "Receber avisos", na{" "}
      <Link to="/" className="link">
        página dos eventos
      </Link>
      , envia ao seu browser no máximo um aviso por dia, só para os filtros que escolheu. O{" "}
      <a href="/feed.xml?lang=pt" className="link">
        feed Atom
      </a>{" "}
      tem todos os eventos novos, para um leitor de feeds.
    </>
  ),
  privacy: "A sua privacidade",
  privacyText: [
    "Não precisa de conta. Um cookie guarda os seus filtros, a vista, o tema e a língua. Se ativar os avisos, o endereço que o seu browser cria para eles fica guardado até os desativar.",
    "As visitas são contadas com um código feito a partir do seu endereço e do seu browser. O código muda todos os dias, por isso ninguém o pode seguir de um dia para o outro. Os cartazes são servidos a partir daqui, e uma sala só sabe que cá esteve se abrir a página dela.",
  ],
  goatcounter: (host) => (
    <>
      As páginas vistas são também contadas pelo {out("https://www.goatcounter.com", "GoatCounter")}
      , em {host}. Recebe a página que abriu, o site que o trouxe até aqui e o tamanho do seu ecrã,
      mas não os filtros nem as pesquisas. Regista também o browser, o sistema, a língua e o país.
      Não usa cookies, e quem o faz diz que não guarda o seu endereço.
    </>
  ),
  software: "Quem está por trás",
  softwareText: (
    <>
      {owner === AUTHOR ? (
        <>
          Este site é alojado por {author}, que também desenvolve a {out(REPO_URL, "Ribalta")}, o
          software livre com que é feito. Qualquer pessoa a pode usar para a sua zona.
        </>
      ) : (
        <>
          {owner && `Este site é mantido por ${owner}. `}É feito com {out(REPO_URL, "Ribalta")},
          software livre de {author} que qualquer pessoa pode usar para a sua zona.
        </>
      )}{" "}
      A ribalta é a fila de luzes na frente de um palco.
    </>
  ),
};

const TEXT = { en, pt };

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-10 grid gap-3">
      <h2 className="text-xl font-bold">{title}</h2>
      {children}
    </section>
  );
}

/** One line per star or label: what it looks like in the list, and what it says. */
function Key({ children }: { children: ReactNode }) {
  return (
    <dl className="grid gap-x-6 sm:grid-cols-[15rem_1fr] [&_dd]:pb-3 sm:[&_dd]:border-t sm:[&_dd]:pt-3 [&_dt]:border-t [&_dt]:pt-3 max-sm:[&_dt]:pb-1">
      {children}
    </dl>
  );
}

function AboutPage() {
  const { t, lang } = useI18n();
  const text = TEXT[lang];
  const { data } = useQuery({
    queryKey: ["status"],
    queryFn: () => api<PublicStatus>("/status"),
  });
  usePageTitle(t.about);
  useVisit();

  return (
    <>
      <SiteHeader />
      <main className="shell pt-6">
        <h1 className="text-3xl font-bold">{text.title}</h1>
        <div className="max-w-[65ch] text-[17px] leading-normal text-pretty">
          <p className="mt-2 text-lg text-muted-foreground">{text.intro}</p>

          <Section title={text.from}>
            {text.fromText(data?.sources.filter((s) => !s.paused).length).map((p, i) => (
              <p key={i}>{p}</p>
            ))}
          </Section>

          <Section title={text.stars}>
            <p>{text.starsIntro}</p>
            <Key>
              {([3, 2, 1] satisfies Fame["level"][]).map((level) => (
                <div key={level} className="contents">
                  <dt className="flex gap-1.5 font-medium">
                    <FameStar level={level} />
                    {t.fame[level]}
                  </dt>
                  <dd>{text.star[level]}</dd>
                </div>
              ))}
              <dt className="font-medium">{text.noStar}</dt>
              <dd>{text.noStarText}</dd>
            </Key>
            <p>{text.starsNote}</p>
          </Section>

          <Section title={text.labels}>
            <Key>
              <dt>
                <NewChip what="event" />
              </dt>
              <dd>{text.isNew}</dd>
              <dt>
                <NewChip what="session" />
              </dt>
              <dd>{text.newSession}</dd>
              <dt>
                <SoldOutLabel />
              </dt>
              <dd>{text.soldOut}</dd>
            </Key>
            <p>{text.gone}</p>
          </Section>

          <Section title={text.follow}>
            <p>{text.followText}</p>
          </Section>

          <Section title={text.privacy}>
            {text.privacyText.map((p, i) => (
              <p key={i}>{p}</p>
            ))}
            {GOATCOUNTER && <p>{text.goatcounter(new URL(GOATCOUNTER).host)}</p>}
          </Section>

          <Section title={text.software}>
            <p>{text.softwareText}</p>
          </Section>
        </div>
      </main>
      <SiteFooter version={data?.version} />
    </>
  );
}
