import { createRootRoute, Link, Outlet } from "@tanstack/react-router";
import type { CSSProperties } from "react";
import { Toaster } from "sonner";
import { Button } from "@/components/ui/button";
import { I18nProvider, useI18n } from "@/lib/i18n";

export const Route = createRootRoute({
  component: () => (
    <I18nProvider>
      <Outlet />
      <Messages />
    </I18nProvider>
  ),
  notFoundComponent: NotFound,
});

function Messages() {
  const { t } = useI18n();
  return (
    <Toaster
      position="bottom-center"
      containerAriaLabel={t.messages}
      toastOptions={{ className: "!font-sans" }}
      style={
        {
          "--normal-bg": "var(--card)",
          "--normal-text": "var(--foreground)",
          "--normal-border": "var(--border)",
        } as CSSProperties
      }
    />
  );
}

/** When drawing a page fails. In the reader's language, and with a way out. */
export function Broken() {
  const { t } = useI18n();
  return (
    <main className="shell py-24">
      <h1 className="text-2xl font-semibold">{t.broken}</h1>
      <p role="alert" className="mt-2 text-muted-foreground">
        {t.brokenHelp}
      </p>
      <Button variant="outline" className="mt-4" onClick={() => location.reload()}>
        {t.reload}
      </Button>
    </main>
  );
}

function NotFound() {
  const { t } = useI18n();
  return (
    <main className="shell py-24">
      <h1 className="text-2xl font-semibold">{t.notFound}</h1>
      <p className="mt-2 text-muted-foreground">{t.notFoundHelp}</p>
      <Link to="/" className="mt-4 inline-block link">
        {t.seeEvents}
      </Link>
    </main>
  );
}
