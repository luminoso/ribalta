import type { SettingsPage, TimerSettings } from "@shared/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import { LoadError, PageTitle } from "@/components/admin-bits";
import { Button } from "@/components/ui/button";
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
            Starts {windowText(readings.time, readings.spread)}, Lisbon time. It is a different
            moment each day.{" "}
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
                Starts {windowText(backups.time, backups.spread)}, Lisbon time. Older backups than
                the newest {backups.keep} are deleted.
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
            In {page.backupDir}. Each one is the whole database: events, posters, sources, rules and
            settings. A second file next to it holds the settings from .env. Both contain passwords
            and keys, so keep them private. The README explains how to restore one.
          </p>
        )}
        {page.backupsPossible && page.backups.length === 0 && (
          <p className="mt-3">No backups yet.</p>
        )}
        <ul className="mt-3 border-b empty:hidden">
          {page.backups.map((b) => (
            <li key={b.name} className="flex flex-wrap justify-between gap-x-4 border-t py-2">
              <span className="[overflow-wrap:anywhere]">{b.name}</span>
              <span className="data text-muted-foreground">{(b.size / 1e6).toFixed(1)} MB</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
