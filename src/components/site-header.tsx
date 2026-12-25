import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { ThemeToggle } from "./theme-toggle";

const navLink =
  "rounded-md px-2.5 py-1.5 text-muted-foreground hover:text-foreground data-[status=active]:font-semibold data-[status=active]:text-foreground";

export function SiteHeader({ children }: { children?: ReactNode }) {
  return (
    <header className="shell flex h-14 items-center gap-1 sm:gap-3">
      <Link
        to="/"
        className="mr-auto text-lg font-bold tracking-tight whitespace-nowrap sm:text-xl"
      >
        Eventos em Aveiro
      </Link>
      {children}
      <nav aria-label="Páginas">
        <Link to="/estado" className={cn(navLink)}>
          Estado
        </Link>
      </nav>
      <ThemeToggle toDark="Usar tema escuro" toLight="Usar tema claro" />
    </header>
  );
}

export function SiteFooter({ version }: { version?: string | undefined }) {
  return (
    <footer className="shell mt-16 flex flex-wrap items-baseline gap-x-6 gap-y-2 border-t py-6 text-sm text-muted-foreground">
      <p className="max-w-[60ch]">
        Informação recolhida uma vez por dia nos sites das salas. Confirme sempre na página oficial
        antes de sair de casa.
      </p>
      <a href="/feed.xml" className="link sm:ml-auto">
        Feed Atom
      </a>
      <Link to="/estado" className="link">
        Estado das fontes
      </Link>
      {version && <span className="data">v{version}</span>}
    </footer>
  );
}
