import { createRootRoute, Link, Outlet } from "@tanstack/react-router";
import type { CSSProperties } from "react";
import { Toaster } from "sonner";

export const Route = createRootRoute({
  component: () => (
    <>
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
    </>
  ),
  notFoundComponent: () => (
    <main className="shell py-24">
      <h1 className="text-2xl font-semibold">Esta página não existe</h1>
      <p className="mt-2 text-muted-foreground">O endereço pode ter mudado.</p>
      <Link to="/" className="link mt-4 inline-block">
        Ver os eventos
      </Link>
    </main>
  ),
});
