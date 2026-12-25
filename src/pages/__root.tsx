import { createRootRoute, Link, Outlet } from "@tanstack/react-router";
import type { CSSProperties } from "react";
import { Toaster } from "sonner";
import { I18nProvider, useI18n } from "@/lib/i18n";

export const Route = createRootRoute({
  component: () => (
    <I18nProvider>
      <Outlet />
      <Toaster
        position="bottom-center"
        toastOptions={{ className: "!font-sans" }}
        style={
          {
            "--normal-bg": "var(--card)",
            "--normal-text": "var(--foreground)",
            "--normal-border": "var(--border)",
          } as CSSProperties
        }
      />
    </I18nProvider>
  ),
  notFoundComponent: NotFound,
});

function NotFound() {
  const { t } = useI18n();
  return (
    <main className="shell py-24">
      <h1 className="text-2xl font-semibold">{t.notFound}</h1>
      <p className="mt-2 text-muted-foreground">{t.notFoundHelp}</p>
      <Link to="/" className="link mt-4 inline-block">
        {t.seeEvents}
      </Link>
    </main>
  );
}
