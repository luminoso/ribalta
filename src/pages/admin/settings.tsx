import type {
  BackupFile,
  ImportResult,
  SettingsPage,
  SiteInfo,
  TimerSettings,
} from "@shared/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { LoadError, PageTitle } from "@/components/admin-bits";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { stamp } from "@/lib/admin";
import { api } from "@/lib/api";

export const Route = createFileRoute("/admin/settings")({ component: SettingsRoute });

const settingsQuery = {
  queryKey: ["admin", "settings"],
  queryFn: () => api<SettingsPage>("/admin/settings"),
  // Never replace what is being edited.
  refetchOnWindowFocus: false,
};

function SettingsRoute() {
  const { data, error } = useQuery(settingsQuery);
  return (
    <>
      <PageTitle>Settings</PageTitle>
      <LoadError error={error} />
      {data && <Settings page={data} />}
    </>
  );
}

/** "09:00" and 45 make "between 09:00 and 09:45". */
function windowText(time: string, spread: number): string {
  const [h = 0, m = 0] = time.split(":").map(Number);
  const end = (h * 60 + m + spread) % 1440;
  const text = `${String(Math.floor(end / 60)).padStart(2, "0")}:${String(end % 60).padStart(2, "0")}`;
  return spread ? `at a random moment between ${time} and ${text}` : `at ${time}`;
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="grid gap-1">
      <span className="font-medium">{label}</span>
      {children}
    </label>
  );
}

function Settings({ page }: { page: SettingsPage }) {
  const client = useQueryClient();
  const [timers, setTimers] = useState<TimerSettings>(page.timers);
  const { readings, backups } = timers;
  const setReadings = (change: Partial<TimerSettings["readings"]>) =>
    setTimers({ ...timers, readings: { ...readings, ...change } });
  const setBackups = (change: Partial<TimerSettings["backups"]>) =>
    setTimers({ ...timers, backups: { ...backups, ...change } });
  const save = useMutation({
    mutationFn: () => api<SettingsPage>("/admin/settings", "PUT", timers),
    onSuccess: (next) => {
      client.setQueryData(settingsQuery.queryKey, next);
      toast.success("Saved");
    },
  });
  const backUp = useMutation({
    mutationFn: () => api<SettingsPage>("/admin/backups", "POST"),
    onSuccess: (next) => {
      client.setQueryData(settingsQuery.queryKey, next);
      toast.success("Backup made");
    },
    onError: (e) => toast.error(e.message),
  });
  const picker = useRef<HTMLInputElement>(null);
  const [chosen, choose] = useState<BackupFile | File | null>(null);
  const restore = useMutation({
    mutationFn: (from: BackupFile | File) =>
      from instanceof File
        ? api<ImportResult>("/admin/backups/import", "POST", from)
        : api<ImportResult>("/admin/backups/restore", "POST", { name: from.name }),
    onSuccess: ({ page: next }) => {
      setTimers(next.timers);
      choose(null);
      // Everything else on screen may be out of date now.
      void client.invalidateQueries();
      client.setQueryData(settingsQuery.queryKey, next);
      toast.success("Backup imported");
    },
  });
  const setChosen = (next: BackupFile | File | null) => {
    restore.reset();
    choose(next);
  };
  const number = (value: number, set: (n: number) => void, max: number, min = 0) => (
    <Input
      type="number"
      required
      min={min}
      max={max}
      value={value}
      onChange={(e) => set(e.target.valueAsNumber || 0)}
      className="w-28 bg-card"
    />
  );

  return (
    <div className="grid gap-12 lg:grid-cols-2">
      <Site site={page.site} />
      <form
        className="grid content-start gap-8"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <section className="grid gap-4">
          <h2 className="text-lg font-bold">Daily reading</h2>
          <div className="flex flex-wrap gap-4">
            <Row label="Start after">
              <Input
                type="time"
                required
                value={readings.time}
                onChange={(e) => setReadings({ time: e.target.value })}
                className="w-32 bg-card"
              />
            </Row>
            <Row label="Vary by, in minutes">
              {number(readings.spread, (spread) => setReadings({ spread }), 720)}
            </Row>
            <Row label="Pause up to, in seconds">
              {number(readings.gap, (gap) => setReadings({ gap }), 900)}
            </Row>
          </div>
          <p className="max-w-[60ch] text-muted-foreground">
            Starts {windowText(readings.time, readings.spread)}, {page.timeZone} time. It is a
            different moment each day.{" "}
            {readings.gap > 0
              ? `Between two sources it waits a random time of up to ${readings.gap} seconds.`
              : "Sources are read one straight after the other."}{" "}
            Readings you start by hand do not wait.
          </p>
          {page.nextReading && <p>Next reading: {stamp(page.nextReading)}</p>}
        </section>

        <section className="grid gap-4">
          <div className="flex items-center gap-3">
            <h2 className="text-lg font-bold" id="daily-backup">
              Daily backup
            </h2>
            <Switch
              aria-labelledby="daily-backup"
              checked={backups.enabled}
              onCheckedChange={(enabled) => setBackups({ enabled })}
            />
          </div>
          {backups.enabled && (
            <>
              <div className="flex flex-wrap gap-4">
                <Row label="Start after">
                  <Input
                    type="time"
                    required
                    value={backups.time}
                    onChange={(e) => setBackups({ time: e.target.value })}
                    className="w-32 bg-card"
                  />
                </Row>
                <Row label="Vary by, in minutes">
                  {number(backups.spread, (spread) => setBackups({ spread }), 720)}
                </Row>
                <Row label="Keep the newest">
                  {number(backups.keep, (keep) => setBackups({ keep }), 365, 1)}
                </Row>
              </div>
              <p className="max-w-[60ch] text-muted-foreground">
                Starts {windowText(backups.time, backups.spread)}, {page.timeZone} time. Older
                backups than the newest {backups.keep} are deleted.
              </p>
            </>
          )}
          {page.nextBackup && <p>Next backup: {stamp(page.nextBackup)}</p>}
        </section>

        <p role="alert" className="text-destructive empty:hidden">
          {save.error?.message}
        </p>
        <Button type="submit" className="justify-self-start" disabled={save.isPending}>
          Save
        </Button>
      </form>

      <section className="min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-bold">Backups</h2>
          <Button
            variant="outline"
            disabled={!page.backupsPossible || backUp.isPending}
            onClick={() => backUp.mutate()}
          >
            Back up now
          </Button>
        </div>
        {!page.backupsPossible ? (
          <p className="mt-2 text-destructive">
            The folder {page.backupDir} does not exist on the server, so nothing is backed up.
          </p>
        ) : (
          <p className="mt-2 max-w-[60ch] text-muted-foreground">
            In {page.backupDir}. Each one is a single archive with everything: events, posters,
            sources, rules, settings and logs, plus the settings from .env. It contains passwords
            and keys, so keep it private.
          </p>
        )}
        {page.backupsPossible && page.backups.length === 0 && (
          <p className="mt-3">No backups yet.</p>
        )}
        <ul className="mt-3 border-b empty:hidden">
          {page.backups.map((b) => (
            <li key={b.name} className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t py-2">
              <span className="mr-auto">
                {stamp(b.at)}{" "}
                <span className="data text-muted-foreground">{(b.size / 1e6).toFixed(1)} MB</span>
              </span>
              <a href={`/api/admin/backups/${b.name}`} download className="link">
                Download
              </a>
              <Button variant="ghost" size="sm" onClick={() => setChosen(b)}>
                Restore
              </Button>
            </li>
          ))}
        </ul>
        <div className="mt-6">
          <h3 className="font-medium">Import a file</h3>
          <p className="mt-1 max-w-[60ch] text-muted-foreground">
            Puts back a backup you downloaded, from this server or another one.
          </p>
          <input
            ref={picker}
            type="file"
            accept=".gz,application/gzip"
            className="sr-only"
            tabIndex={-1}
            aria-label="Backup file"
            onChange={(e) => {
              setChosen(e.target.files?.[0] ?? null);
              // So that the same file can be picked again.
              e.target.value = "";
            }}
          />
          <Button variant="outline" className="mt-3" onClick={() => picker.current?.click()}>
            Choose a file
          </Button>
        </div>
        {restore.data && restore.data.envDiffers.length > 0 && (
          <p role="status" className="mt-4 max-w-[60ch]">
            These settings come from .env and were different in the backup:{" "}
            {restore.data.envDiffers.join(", ")}. They were not changed. The old values are in
            settings.env inside the archive.
          </p>
        )}
        <Dialog
          open={chosen !== null}
          onOpenChange={(open) => {
            if (!open && !restore.isPending) setChosen(null);
          }}
        >
          <DialogContent className="text-[15px] sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Replace everything with this backup?</DialogTitle>
              <DialogDescription className="text-[15px]">
                {chosen && [chosen instanceof File ? chosen.name : stamp(chosen.at)]}. Events,
                sources, rules, settings, subscribers and logs go back to how they were.{" "}
                {page.backupsPossible
                  ? "What is here now is backed up first."
                  : "There is no backup folder, so what is here now will be lost."}
              </DialogDescription>
            </DialogHeader>
            <p role="alert" className="text-destructive empty:hidden">
              {restore.error?.message}
            </p>
            <DialogFooter>
              <Button
                variant="destructive"
                disabled={restore.isPending}
                onClick={() => chosen && restore.mutate(chosen)}
              >
                {restore.isPending ? "Replacing" : "Replace everything"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </section>
    </div>
  );
}

function Site({ site }: { site: SiteInfo }) {
  const [draft, setDraft] = useState(site);
  const save = useMutation({
    mutationFn: () => api<SettingsPage>("/admin/site", "PUT", draft),
    // The name is written into the page itself.
    onSuccess: () => location.reload(),
  });
  const field = (key: keyof SiteInfo, label: string, required = true) => (
    <Row label={label}>
      <Input
        required={required}
        maxLength={60}
        value={draft[key]}
        onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}
        className="bg-card"
      />
    </Row>
  );
  return (
    <form
      className="grid content-start gap-4 border-b pb-10 lg:col-span-2"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <h2 className="text-lg font-bold">This site</h2>
      <div className="grid gap-4 sm:grid-cols-3">
        {field("name", "Name")}
        {field("area", "Area (optional)", false)}
        {field("owner", "Run by (optional)", false)}
      </div>
      <p className="text-muted-foreground">
        The top of every page says "{draft.name}", and the bottom says "
        {draft.owner ? `${draft.owner}'s instance of Ribalta` : "Powered by Ribalta"}".
        {draft.area && ` Readers see events "in and around ${draft.area}".`}
      </p>
      <p role="alert" className="text-destructive empty:hidden">
        {save.error?.message}
      </p>
      <Button type="submit" className="justify-self-start" disabled={save.isPending}>
        Save
      </Button>
    </form>
  );
}
