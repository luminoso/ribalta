import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link, Outlet } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api";

export const Route = createFileRoute("/admin")({ component: AdminLayout });

interface Session {
  signedIn: boolean;
  configured: boolean;
}

const TABS = [
  ["/admin", "Overview"],
  ["/admin/sources", "Sources"],
  ["/admin/runs", "Activity"],
  ["/admin/ai", "AI parser"],
] as const;

function AdminLayout() {
  const client = useQueryClient();
  const session = useQuery({
    queryKey: ["admin", "session"],
    queryFn: () => api<Session>("/admin/session"),
  });
  useEffect(() => {
    document.title = "Admin, Eventos em Aveiro";
    document.documentElement.lang = "en";
    return () => {
      document.title = "Eventos em Aveiro";
      document.documentElement.lang = "pt-PT";
    };
  }, []);

  if (session.isPending) return null;
  if (!session.data?.signedIn) return <SignIn configured={session.data?.configured ?? true} />;
  return (
    <>
      <header className="border-b bg-card">
        <div className="shell flex min-h-14 flex-wrap items-center gap-x-6 gap-y-1 py-2">
          <Link to="/" className="text-lg font-bold tracking-tight" title="Open the public page">
            Eventos em Aveiro
          </Link>
          <nav aria-label="Admin" className="flex gap-1 max-sm:order-last max-sm:w-full">
            {TABS.map(([to, label]) => (
              <Link
                key={to}
                to={to}
                activeOptions={{ exact: to === "/admin" }}
                className="rounded-md px-2.5 py-1.5 text-muted-foreground hover:text-foreground data-[status=active]:bg-muted data-[status=active]:font-semibold data-[status=active]:text-foreground"
              >
                {label}
              </Link>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-1">
            <ThemeToggle toDark="Use dark theme" toLight="Use light theme" />
            <Button
              variant="ghost"
              onClick={async () => {
                await api("/admin/logout", "POST", {});
                client.removeQueries({ queryKey: ["admin"] });
                await session.refetch();
              }}
            >
              Sign out
            </Button>
          </div>
        </div>
      </header>
      <main className="shell pt-6 pb-16">
        <Outlet />
      </main>
    </>
  );
}

function SignIn({ configured }: { configured: boolean }) {
  const client = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api("/admin/login", "POST", {
        password: String(new FormData(e.currentTarget).get("password")),
      });
      await client.invalidateQueries({ queryKey: ["admin"] });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <main className="mx-auto grid min-h-[80dvh] max-w-sm content-center px-4">
      <h1 className="text-2xl font-bold">Admin</h1>
      {configured ? (
        <form onSubmit={submit} className="mt-4 grid gap-3">
          <label className="grid gap-1.5">
            <span className="font-medium">Password</span>
            <Input
              name="password"
              type="password"
              autoComplete="current-password"
              required
              autoFocus
              aria-invalid={error ? true : undefined}
              aria-describedby="sign-in-error"
              className="bg-card"
            />
          </label>
          <p id="sign-in-error" role="alert" className="text-destructive empty:hidden">
            {error}
          </p>
          <Button type="submit" disabled={busy}>
            Sign in
          </Button>
        </form>
      ) : (
        <p className="mt-2 text-muted-foreground">
          The admin area is off. Set <code>ADMIN_PASSWORD</code> in the server's environment and
          restart it.
        </p>
      )}
      <Link to="/" className="link mt-6 justify-self-start">
        Back to the events
      </Link>
    </main>
  );
}
