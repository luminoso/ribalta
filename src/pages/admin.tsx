import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link, Outlet } from "@tanstack/react-router";
import { UserRound } from "lucide-react";
import { useEffect, useState, type SubmitEvent } from "react";
import { toast } from "sonner";
import { messageOf } from "@shared/errors";
import { Credit } from "@/components/site-header";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { setTimeZone } from "@/lib/admin";
import { api } from "@/lib/api";
import { SITE } from "@/lib/site";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/admin")({ component: AdminLayout });

interface Session {
  signedIn: boolean;
  who: string | null;
  password: boolean;
  timeZone: string;
  version: string;
  /** Name of the sign-in provider, such as Authelia. */
  provider: string | null;
}
const SESSION = ["admin", "session"];

/** Why the provider sent the browser back without a session. */
const SIGN_IN_ERRORS: Record<string, string> = {
  refused: "Your account is not on the list of admins for this site.",
  expired: "That sign-in took too long or was started elsewhere. Try again.",
  unreachable: "The sign-in service could not be reached. The server log has the details.",
  failed: "The sign-in service answered with an error. The server log has the details.",
};

const TABS = [
  ["/admin", "Overview"],
  ["/admin/sources", "Sources"],
  ["/admin/runs", "Activity"],
  ["/admin/ai", "AI"],
  ["/admin/settings", "Settings"],
] as const;

function AdminLayout() {
  const client = useQueryClient();
  const session = useQuery({
    queryKey: SESSION,
    queryFn: async () => {
      const before = client.getQueryData<{ signedIn: boolean; ended: boolean }>(SESSION);
      const next = await api<Session>("/admin/session");
      const ended = !next.signedIn && before !== undefined && (before.signedIn || before.ended);
      // Back in, perhaps from another tab. What failed meanwhile is asked for again.
      if (next.signedIn && before?.ended) {
        void client.invalidateQueries({
          queryKey: ["admin"],
          predicate: (q) => q.queryKey[1] !== SESSION[1],
        });
      }
      return { ...next, ended };
    },
    // Asked again whenever somebody comes back to this window.
    staleTime: 0,
  });
  const signOut = useMutation({
    mutationFn: () => api("/admin/logout", "POST", {}),
    onSuccess: async () => {
      client.removeQueries({ queryKey: ["admin"] });
      await session.refetch();
    },
    onError: (e) => toast.error(`You are still signed in. ${e.message}`),
  });
  useEffect(() => {
    document.title = `Admin, ${SITE.name}`;
    document.documentElement.lang = "en";
  }, []);

  if (session.isPending) return null;
  if (session.data) setTimeZone(session.data.timeZone);
  const ended = session.data?.ended ?? false;
  if (!session.data?.signedIn && !ended) return <SignIn session={session.data} />;
  const who = session.data?.who;
  const page = (
    <>
      <header className="border-b bg-card">
        <div className="shell flex min-h-14 flex-wrap items-center gap-x-6 gap-y-1 py-2">
          <Link to="/" className="text-lg font-bold tracking-tight" title="Open the public page">
            {SITE.name}
          </Link>
          <nav
            aria-label="Admin"
            className="flex flex-wrap gap-1 max-sm:order-last max-sm:-mx-2 max-sm:w-[calc(100%+1rem)] max-sm:gap-0"
          >
            {TABS.map(([to, label]) => (
              <Link
                key={to}
                to={to}
                activeOptions={{ exact: to === "/admin" }}
                className="rounded-md px-2.5 py-1.5 text-muted-foreground hover:text-foreground data-[status=active]:bg-muted data-[status=active]:font-semibold data-[status=active]:text-foreground max-sm:px-2"
              >
                {label}
              </Link>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-1">
            <Link
              to="/admin/sessions"
              title="Who is signed in"
              className={buttonVariants({ variant: "ghost", className: "max-sm:px-2" })}
            >
              <UserRound aria-hidden />
              <span className="sr-only">Signed in as </span>
              <span className="max-w-40 truncate max-sm:sr-only">{who}</span>
            </Link>
            <ThemeToggle toDark="Use dark theme" toLight="Use light theme" />
            <Button variant="ghost" disabled={signOut.isPending} onClick={() => signOut.mutate()}>
              Sign out
            </Button>
          </div>
        </div>
      </header>
      <main className="shell pt-6 pb-16">
        <Outlet />
      </main>
      <footer className="shell border-t py-5 text-sm text-muted-foreground">
        <Credit by="by" /> <span className="data">v{session.data?.version}</span>
      </footer>
    </>
  );
  return (
    <>
      {ended && <SignIn session={session.data} ended />}
      {/* Kept while somebody signs in again, or what they had typed would be lost. */}
      <div hidden={ended}>{page}</div>
    </>
  );
}

function SignIn({ session, ended }: { session: Session | undefined; ended?: boolean }) {
  const client = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const reason = new URLSearchParams(location.search).get("signin");
  const provider = session?.provider;
  const submit = async (e: SubmitEvent<HTMLFormElement>) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api("/admin/login", "POST", {
        password: new FormData(e.currentTarget).get("password"),
      });
      await client.invalidateQueries({ queryKey: ["admin"] });
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <main className="mx-auto grid min-h-[80dvh] max-w-sm content-center px-4">
      <h1 className="text-2xl font-bold">Admin</h1>
      {ended && (
        <p role="status" className="mt-3">
          Your session has ended. Keep this tab open: what you had typed is still here, and comes
          back when you sign in again.
        </p>
      )}
      {reason && SIGN_IN_ERRORS[reason] && (
        <p role="alert" className="mt-3 text-destructive">
          {SIGN_IN_ERRORS[reason]}
        </p>
      )}
      {provider && (
        <a
          href="/api/admin/oidc/start"
          target={ended ? "_blank" : undefined}
          className={buttonVariants({ className: "mt-4" })}
        >
          Sign in with {provider}
          {ended && " in a new tab"}
        </a>
      )}
      {session?.password && (
        <form
          onSubmit={(e) => void submit(e)}
          className={cn("grid gap-3", provider ? "mt-8" : "mt-4")}
        >
          <label className="grid gap-1.5">
            <span className="font-medium">Password</span>
            <Input
              name="password"
              type="password"
              autoComplete="current-password"
              required
              autoFocus={!provider}
              aria-invalid={error ? true : undefined}
              aria-describedby="sign-in-error"
              className="bg-card"
            />
          </label>
          <p id="sign-in-error" role="alert" className="text-destructive empty:hidden">
            {error}
          </p>
          <Button type="submit" variant={provider ? "outline" : "default"} disabled={busy}>
            Sign in with the password
          </Button>
        </form>
      )}
      {session && !session.password && !provider && (
        <p className="mt-2 text-muted-foreground">
          The admin area is off: <code>PASSWORD_LOGIN</code> is <code>false</code> and no other way
          to sign in is set up. The README explains both.
        </p>
      )}
      {!session && (
        <p role="alert" className="mt-2 text-destructive">
          The server did not answer. Reload the page to try again.
        </p>
      )}
      <Link to="/" className="mt-6 justify-self-start link">
        Back to the events
      </Link>
    </main>
  );
}
