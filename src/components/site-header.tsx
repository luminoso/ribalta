import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { useI18n } from "@/lib/i18n";
import { AUTHOR, REPO_URL } from "@shared/project";
import { SITE } from "@/lib/site";
import { cn } from "@/lib/utils";
import { ThemeToggle } from "./theme-toggle";
import { Button } from "./ui/button";

const navLink =
  "rounded-md px-2.5 py-1.5 text-muted-foreground hover:text-foreground data-[status=active]:font-semibold data-[status=active]:text-foreground";

export function SiteHeader({ children }: { children?: ReactNode }) {
  const { t, lang, setLang } = useI18n();
  const other = lang === "en" ? "pt" : "en";
  return (
    <header className="shell flex h-14 items-center gap-1 sm:gap-3">
      <Link
        to="/"
        className="mr-auto text-lg font-bold tracking-tight whitespace-nowrap sm:text-xl"
      >
        {t.site}
      </Link>
      {children}
      <nav aria-label={t.pages} className="flex">
        <Link to="/added" className={navLink}>
          {t.added}
        </Link>
        <Link to="/status" className={cn(navLink, "max-sm:hidden")}>
          {t.status}
        </Link>
        <Link to="/about" className={cn(navLink, "max-sm:hidden")}>
          {t.about}
        </Link>
      </nav>
      <div className="flex">
        <Button
          variant="ghost"
          size="icon"
          lang={other}
          aria-label={t.otherLang}
          title={t.otherLang}
          onClick={() => setLang(other)}
        >
          {other.toUpperCase()}
        </Button>
        <ThemeToggle toDark={t.toDark} toLight={t.toLight} />
      </div>
    </header>
  );
}

/** The author is named on other people's installations. On their own, the owner says it. */
export function Credit({ by }: { by: string }) {
  return (
    <>
      <a href={REPO_URL} target="_blank" rel="noreferrer" className="link">
        Ribalta
      </a>
      {SITE.owner !== AUTHOR && ` ${by} ${AUTHOR}`}
    </>
  );
}

export function SiteFooter({ version }: { version?: string | undefined }) {
  const { t, lang } = useI18n();
  return (
    <footer className="shell mt-16 flex flex-wrap items-baseline gap-x-6 gap-y-2 border-t py-6 text-sm text-muted-foreground">
      <p className="max-w-[60ch]">{t.footer}</p>
      <a href={lang === "en" ? "/feed.xml" : `/feed.xml?lang=${lang}`} className="link sm:ml-auto">
        {t.feed}
      </a>
      <Link to="/about" className="link">
        {t.about}
      </Link>
      <Link to="/status" className="link">
        {t.sourceStatus}
      </Link>
      <span>
        {t.instance[0]}
        <Credit by={t.by} />
        {t.instance[1]} {version && <span className="data">v{version}</span>}
      </span>
    </footer>
  );
}
