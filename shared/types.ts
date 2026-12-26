export const CATEGORIES = [
  "music",
  "theatre",
  "dance",
  "comedy",
  "cinema",
  "family",
  "exhibitions",
  "workshops",
  "talks",
  "other",
] as const;
export type Category = (typeof CATEGORIES)[number];

export type Status = "on_sale" | "sold_out" | "unknown";

/** Lisbon wall time: "2027-01-16T16:00", or "2027-01-16" when the source gives no time. */
export interface Session {
  start: string;
  /** Last day (or last session) when the source only publishes a range. */
  end?: string;
  room?: string;
  /** The day it was found, when the show was already listed with other sessions. */
  newSince?: string;
}

/** The first one that is not over. A run that has begun counts until its last day. */
export const nextSession = (sessions: Session[], today: string): Session | undefined =>
  sessions.find((s) => (s.end ?? s.start).slice(0, 10) >= today);

/** 1: has a Wikipedia page. One more for many languages, and one more for many readers. */
export interface Fame {
  level: 1 | 2 | 3;
  name: string;
  what: { en: string | null; pt: string | null };
  url: { en: string; pt: string };
  languages: number;
  /** Average per month over a year, on the Portuguese and English pages. */
  views: number;
}

export interface EventItem {
  id: number;
  title: string;
  subtitle: string | null;
  venue: string;
  city: string | null;
  category: Category;
  /** What it is about, in one or two sentences. The same text twice when only the venue's exists. */
  brief: { en: string | null; pt: string | null };
  /** People and works in it that Wikipedia knows, best known first. */
  known: Fame[];
  description: string | null;
  image: string | null;
  url: string;
  price: string | null;
  status: Status;
  sessions: Session[];
  /** The day it was announced as new. Null for events that were there when tracking began. */
  newSince: string | null;
  /** The day it was first found. */
  firstSeen: string;
  sources: string[];
}

export interface EventsResponse {
  events: EventItem[];
  updatedAt: string | null;
  area: string;
  version: string;
}

export type FetchMode = "auto" | "direct" | "byparr";

export type Parser = "rules" | "ai";

export type AiProvider = "openrouter" | "compatible";

/** What the admin sees. The keys themselves never leave the server. */
export interface AiSettings {
  /** The one in use. */
  provider: AiProvider;
  /** Also write a short description of every event. */
  describe: boolean;
  /** Each keeps its own settings, so switching back needs no typing. */
  providers: {
    id: AiProvider;
    name: string;
    baseUrl: string;
    /** The address can be changed. */
    ownAddress: boolean;
    model: string;
    keyHint: string | null;
    /** Name of the environment variable that sets the key, if one does. */
    keyFromEnv: string | null;
  }[];
  /** A model can be asked now. */
  ready: boolean;
}

export interface AiModel {
  id: string;
  name: string;
  /** US dollars per million tokens. null when the service does not say. */
  promptPrice: number | null;
  completionPrice: number | null;
}

/** Rules written by the model, not saved yet. */
export interface GeneratedRules {
  recipe: string;
  problems: string[];
  tries: number;
  cost: number;
  /** What the rules read from the pages of a few events. */
  samples: {
    title: string;
    url: string;
    sessions: Session[];
    description: string | null;
    price: string | null;
  }[];
}

export type RulesJob =
  | { state: "working"; step: string }
  | { state: "done"; result: GeneratedRules }
  | { state: "failed"; error: string };

export interface TimerSettings {
  /** Starts at a random moment in the `spread` minutes after `time`, Lisbon time. */
  readings: {
    time: string;
    spread: number;
    /** Longest pause between two sources, in seconds. */
    gap: number;
  };
  backups: { enabled: boolean; time: string; spread: number; keep: number };
}

export interface BackupFile {
  name: string;
  size: number;
  at: string;
}

export interface SiteInfo {
  /** Shown at the top of every page. */
  name: string;
  /** "Upcoming events in and around ...". Empty for no mention. */
  area: string;
  /** Whose installation this is. Empty for no mention. */
  owner: string;
}

export interface SettingsPage {
  site: SiteInfo;
  timers: TimerSettings;
  nextReading: string | null;
  nextBackup: string | null;
  backupDir: string;
  /** The zone that all timer settings are in. */
  timeZone: string;
  /** The backup folder exists. */
  backupsPossible: boolean;
  backups: BackupFile[];
}

export interface ImportResult {
  page: SettingsPage;
  /** Settings from .env that were different when the backup was made. */
  envDiffers: string[];
}

export interface AdminAction {
  id: number;
  at: string;
  /** null when nobody was signed in, as with a wrong password. */
  who: string | null;
  ip: string;
  type: (typeof ACTION_TYPES)[number];
  failed: boolean;
  what: string;
}

export const ACTION_TYPES = ["source", "sign-in", "ai", "backup", "database", "settings"] as const;
/** Everything the activity log can be filtered by. */
export const ACTIVITY_TYPES = ["reading", ...ACTION_TYPES] as const;
export type ActivityType = (typeof ACTIVITY_TYPES)[number];

export type ActivityItem =
  { type: "reading"; at: string; run: Run } | ({ type: AdminAction["type"] } & AdminAction);

export interface ActivityPage {
  items: ActivityItem[];
  /** Pass it as `before` for older ones. null when there are none. */
  next: string | null;
}

/** What a model made of a small question. */
export interface AiTest {
  /** The one that answered, which is another one for "latest" models. */
  model: string;
  ms: number;
  cost: number;
  /** It read the question right, not only in the right shape. */
  correct: boolean;
}

export interface SourceRow {
  id: string;
  name: string;
  url: string;
  enabled: boolean;
  fetchMode: FetchMode;
  parser: Parser;
  recipe: unknown;
  aiHint: string;
  hasDefault: boolean;
  tracked: number;
  upcoming: number;
  lastRun: RunSource | null;
  lastChange: string | null;
  history: { runId: number; listed: number; ok: boolean }[];
}

/** An event as one source gave it, before copies are joined. */
export interface SourceEvent {
  id: number;
  key: string;
  title: string;
  url: string;
  venue: string;
  city: string | null;
  category: Category;
  price: string | null;
  status: Status;
  sessions: Session[];
  firstSeen: string;
  /** When the event's own page was last read. */
  detailAt: string | null;
  /** Readings in a row that did not list it. */
  misses: number;
  gone: boolean;
  /** Joined with this one from another source, which is what readers see. */
  shownAs: { title: string; sources: string[] } | null;
  /** The other sources that list it too. */
  alsoFrom: string[];
}

export const CHANGE_KINDS = ["new", "returned", "soldOut", "onSale", "moved", "gone"] as const;
export type ChangeKind = (typeof CHANGE_KINDS)[number];
/** Event titles by what happened to them. */
export type ChangeLog = Record<ChangeKind, string[]>;

export interface RunSource {
  runId: number;
  sourceId: string;
  sourceName: string;
  startedAt: string;
  ok: boolean;
  via: "direct" | "byparr" | null;
  ms: number;
  listed: number;
  excluded: number;
  /** US dollars spent on the AI parser. */
  cost: number;
  error: string | null;
  warnings: string[];
  changes: ChangeLog;
}

export interface Run {
  id: number;
  trigger: "schedule" | "manual" | "startup" | "cli";
  /** Who pressed the button, for a manual one. */
  startedBy: string | null;
  startedAt: string;
  finishedAt: string | null;
  status: "running" | "ok" | "partial" | "failed";
  notified: number;
  /** US dollars spent on describing events. */
  aboutCost: number;
  sources: RunSource[];
}

export interface PreviewResult {
  via: string;
  fetchedAt: string;
  cached: boolean;
  matched: number;
  cost: number;
  items: {
    title: string;
    venue: string | null;
    category: string | null;
    sessions: Session[];
    status: Status;
    price: string | null;
    url: string | null;
    excludedBy: string | null;
    problem: string | null;
  }[];
}

export interface AdminStats {
  upcoming: number;
  soldOut: number;
  subscribers: number;
  viewsToday: number;
  visitorsToday: number;
  days: { day: string; views: number; visitors: number }[];
  nextRun: string | null;
  running: boolean;
  byparr: string | null;
}

/** The public status page. Errors stay general here; the admin area has the details. */
export interface PublicStatus {
  area: string;
  version: string;
  nextRun: string | null;
  running: boolean;
  upcoming: number;
  sources: {
    id: string;
    name: string;
    url: string;
    paused: boolean;
    lastChecked: string | null;
    lastSuccess: string | null;
    lastChange: string | null;
    ok: boolean | null;
    upcoming: number;
    history: { at: string; listed: number; ok: boolean }[];
  }[];
  byMonth: { month: string; count: number }[];
  byCategory: { name: string; count: number }[];
  changes: { at: string; source: string; kind: ChangeKind; title: string }[];
}
