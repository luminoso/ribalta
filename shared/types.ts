export const CATEGORIES = [
  "Música",
  "Teatro",
  "Dança",
  "Comédia",
  "Cinema",
  "Família",
  "Exposições",
  "Workshops",
  "Conversas",
  "Outros",
] as const;
export type Category = (typeof CATEGORIES)[number];

export type Status = "on_sale" | "sold_out" | "unknown";

/** Lisbon wall time: "2027-01-16T16:00", or "2027-01-16" when the source gives no time. */
export interface Session {
  start: string;
  /** Last day (or last session) when the source only publishes a range. */
  end?: string;
  room?: string;
}

export interface EventItem {
  id: number;
  title: string;
  subtitle: string | null;
  venue: string;
  city: string | null;
  category: Category;
  description: string | null;
  image: string | null;
  url: string;
  price: string | null;
  status: Status;
  sessions: Session[];
  /** The day it was announced as new. Null for events that were there when tracking began. */
  newSince: string | null;
  sources: string[];
}

export interface EventsResponse {
  events: EventItem[];
  updatedAt: string | null;
  area: string;
  version: string;
}

export interface Filters {
  q: string;
  categories: string[];
  cities: string[];
  venues: string[];
  when: "all" | "week" | "weekend" | "month";
  hideSoldOut: boolean;
}

export type FetchMode = "auto" | "direct" | "byparr";

export type Parser = "rules" | "ai";

/** What the admin sees. The key itself never leaves the server. */
export interface AiSettings {
  baseUrl: string;
  model: string;
  keyHint: string | null;
  keyFromEnv: boolean;
}

export interface AiModel {
  id: string;
  name: string;
  context: number;
  /** US dollars per million tokens. */
  promptPrice: number;
  completionPrice: number;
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

export interface ChangeLog {
  new: string[];
  changed: string[];
  gone: string[];
}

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
  startedAt: string;
  finishedAt: string | null;
  status: "running" | "ok" | "partial" | "failed";
  newCount: number;
  changedCount: number;
  goneCount: number;
  notified: number;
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
  changes: { at: string; source: string; kind: "new" | "changed" | "gone"; text: string }[];
}
