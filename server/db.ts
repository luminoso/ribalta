import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { config } from "./env.ts";
import { DEFAULT_SOURCES } from "./sources.ts";

const quote = (s: string) => `'${s.replaceAll("'", "''")}'`;

/** Each entry runs once, in order. Append only: PRAGMA user_version counts how many have run. */
const MIGRATIONS = [
  `CREATE TABLE sources (
     id TEXT PRIMARY KEY,
     name TEXT NOT NULL,
     url TEXT NOT NULL,
     enabled INTEGER NOT NULL DEFAULT 1,
     fetch_mode TEXT NOT NULL DEFAULT 'auto',
     parser TEXT NOT NULL DEFAULT 'rules',
     recipe TEXT NOT NULL,
     ai_hint TEXT NOT NULL DEFAULT '',
     ai_hash TEXT,
     ai_result TEXT,
     baselined INTEGER NOT NULL DEFAULT 0,
     snapshot TEXT,
     snapshot_at TEXT,
     snapshot_via TEXT,
     position INTEGER NOT NULL DEFAULT 0
   );
   CREATE TABLE events (
     id INTEGER PRIMARY KEY,
     key TEXT NOT NULL UNIQUE,
     title TEXT NOT NULL,
     subtitle TEXT,
     venue TEXT NOT NULL,
     city TEXT,
     category TEXT NOT NULL,
     description TEXT,
     image TEXT,
     url TEXT NOT NULL,
     price TEXT,
     status TEXT NOT NULL,
     sessions TEXT NOT NULL,
     last_date TEXT NOT NULL,
     listed_dates TEXT NOT NULL,
     first_seen TEXT NOT NULL,
     announced_at TEXT,
     detail_at TEXT
   );
   CREATE INDEX events_last_date ON events (last_date);
   CREATE TABLE event_sources (
     event_id INTEGER NOT NULL REFERENCES events ON DELETE CASCADE,
     source_id TEXT NOT NULL REFERENCES sources ON DELETE CASCADE,
     misses INTEGER NOT NULL DEFAULT 0,
     PRIMARY KEY (event_id, source_id)
   );
   CREATE TABLE runs (
     id INTEGER PRIMARY KEY,
     trigger TEXT NOT NULL,
     started_at TEXT NOT NULL,
     finished_at TEXT,
     status TEXT NOT NULL,
     notified INTEGER NOT NULL DEFAULT 0
   );
   CREATE TABLE run_sources (
     run_id INTEGER NOT NULL REFERENCES runs ON DELETE CASCADE,
     source_id TEXT NOT NULL,
     source_name TEXT NOT NULL,
     started_at TEXT NOT NULL,
     ok INTEGER NOT NULL,
     via TEXT,
     ms INTEGER NOT NULL,
     listed INTEGER NOT NULL DEFAULT 0,
     excluded INTEGER NOT NULL DEFAULT 0,
     error TEXT,
     warnings TEXT NOT NULL DEFAULT '[]',
     changes TEXT NOT NULL,
     change_count INTEGER NOT NULL DEFAULT 0,
     cost REAL NOT NULL DEFAULT 0,
     PRIMARY KEY (run_id, source_id)
   );
   CREATE INDEX run_sources_source ON run_sources (source_id, run_id);
   CREATE TABLE visits (
     day TEXT NOT NULL,
     visitor TEXT NOT NULL,
     views INTEGER NOT NULL DEFAULT 1,
     PRIMARY KEY (day, visitor)
   );
   CREATE TABLE push_subscriptions (
     endpoint TEXT PRIMARY KEY,
     p256dh TEXT NOT NULL,
     auth TEXT NOT NULL,
     filters TEXT NOT NULL,
     created_at TEXT NOT NULL
   );
   CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);`,
  `CREATE TABLE posters (
     event_id INTEGER PRIMARY KEY REFERENCES events ON DELETE CASCADE,
     source_url TEXT NOT NULL,
     type TEXT NOT NULL,
     data BLOB NOT NULL
   );
   ALTER TABLE runs ADD COLUMN only_source TEXT;
   UPDATE events SET listed_dates = '';`,
  // Categories were stored under their Portuguese names.
  `UPDATE events SET category = CASE category WHEN 'Música' THEN 'music' WHEN 'Teatro' THEN 'theatre' WHEN 'Dança' THEN 'dance' WHEN 'Comédia' THEN 'comedy' WHEN 'Cinema' THEN 'cinema' WHEN 'Família' THEN 'family' WHEN 'Exposições' THEN 'exhibitions' WHEN 'Workshops' THEN 'workshops' WHEN 'Conversas' THEN 'talks' WHEN 'Outros' THEN 'other' ELSE category END;
   UPDATE push_subscriptions SET filters = replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(filters, '"Música"', '"music"'), '"Teatro"', '"theatre"'), '"Dança"', '"dance"'), '"Comédia"', '"comedy"'), '"Cinema"', '"cinema"'), '"Família"', '"family"'), '"Exposições"', '"exhibitions"'), '"Workshops"', '"workshops"'), '"Conversas"', '"talks"'), '"Outros"', '"other"');`,
  `ALTER TABLE events ADD COLUMN summary TEXT;
   ALTER TABLE events ADD COLUMN about TEXT;
   ALTER TABLE events ADD COLUMN about_hash TEXT;
   ALTER TABLE runs ADD COLUMN about_cost REAL NOT NULL DEFAULT 0;
   CREATE TABLE known_names (key TEXT PRIMARY KEY, data TEXT NOT NULL, checked_at TEXT NOT NULL);`,
  `CREATE TABLE admin_log (
     id INTEGER PRIMARY KEY,
     at TEXT NOT NULL,
     who TEXT,
     ip TEXT NOT NULL,
     kind TEXT NOT NULL,
     what TEXT NOT NULL
   );`,
  // BOL's larger poster, for sources whose rules were saved before it was read.
  `UPDATE sources SET recipe = json_pretty(json_set(recipe, '$.detail.image',
       json('{"sel":"meta[property=\\"og:image\\"]","attr":"content"}')), '  ')
     WHERE json_valid(recipe) AND json_extract(recipe, '$.key.prefix') = 'bol'
       AND json_extract(recipe, '$.detail') IS NOT NULL
       AND json_extract(recipe, '$.detail.image') IS NULL;
   UPDATE events SET detail_at = NULL WHERE key LIKE 'bol:%';`,
  // Failed questions to Wikipedia were remembered as "nobody".
  "DELETE FROM known_names WHERE data = 'null';",
  // BOL: a search with one result leads to that event, and one with none says so.
  `UPDATE sources SET recipe = json_pretty(json_set(recipe,
       '$.single', json_object(
         'category', '#infoNomeEsp + span',
         'city', json_extract(recipe, '$.fields.city'),
         'soldOut', 'li.itemEsgotado'),
       '$.empty', '#Corpo_MensagemSemResultados'), '  ')
     WHERE json_valid(recipe) AND json_extract(recipe, '$.key.prefix') = 'bol'
       AND json_extract(recipe, '$.single') IS NULL;
   INSERT OR IGNORE INTO sources (id, name, url, recipe, position)
     SELECT v.column1, v.column2, 'https://www.bol.pt/Comprar/Pesquisa?q=&dist=1&e=' || v.column3,
       json_pretty(json_set(s.recipe, '$.fields.city.const', 'Aveiro', '$.single.city.const', 'Aveiro'), '  '),
       (SELECT max(position) + v.column4 FROM sources)
     FROM sources s, (VALUES
       ('bol_campus_santiago', 'Campus de Santiago', 'GMDUdaK9', 1),
       ('bol_campus_univ_santiago', 'Campus Univ. Santiago', 'ejQu', 2)) v
     WHERE s.id = 'bol_agueda' AND json_extract(s.recipe, '$.key.prefix') = 'bol';`,
  // The first default was 14.
  `UPDATE settings SET value = json_set(value, '$.backups.keep', 5)
     WHERE key = 'timers' AND json_extract(value, '$.backups.keep') = 14;`,
  // The admin log gets types, and a reading knows who started it instead of having a line of its own.
  `ALTER TABLE admin_log RENAME COLUMN kind TO type;
   ALTER TABLE admin_log ADD COLUMN failed INTEGER NOT NULL DEFAULT 0;
   ALTER TABLE runs ADD COLUMN started_by TEXT;
   UPDATE runs SET started_by = (SELECT who FROM admin_log l
       WHERE l.what LIKE 'Started a reading%' AND l.at >= runs.started_at ORDER BY l.at LIMIT 1)
     WHERE trigger = 'manual';
   DELETE FROM admin_log WHERE what LIKE 'Started a reading%';
   UPDATE admin_log SET failed = 1 WHERE type = 'refused' OR what LIKE '%which failed';
   UPDATE admin_log SET type = CASE
       WHEN what LIKE '%backup%' THEN 'backup'
       WHEN what LIKE '%AI %' THEN 'ai'
       WHEN type IN ('refused', 'sign-in') THEN 'sign-in'
       WHEN what LIKE 'Changed the timers%' OR what LIKE '%notification' THEN 'settings'
       ELSE 'source' END;
   CREATE INDEX admin_log_at ON admin_log (at);`,
  // The venues on Ticketline, off like all built-in ones. A new installation gets them below.
  DEFAULT_SOURCES.filter((s) => s.url.startsWith("https://www.ticketline.pt/salas/"))
    .map(
      (s) =>
        `INSERT OR IGNORE INTO sources (id, name, url, recipe, position, enabled)
           SELECT ${[s.id, s.name, s.url, JSON.stringify(s.recipe, null, 2)].map(quote).join(", ")},
             max(position) + 1, 0 FROM sources HAVING count(*) > 0;`,
    )
    .join("\n"),
  // An endDate is now the time a show ends, except where the rules say otherwise.
  `UPDATE sources SET recipe = json_pretty(json_set(recipe, '$.endDateIsShow', json('true')), '  ')
     WHERE json_valid(recipe) AND (url LIKE '%bol.pt/%' OR json_extract(recipe, '$.key.prefix') = 'bol');`,
  // Ílhavo's town hall and newspaper, off as well.
  DEFAULT_SOURCES.filter((s) => ["cm-ilhavo", "o-ilhavense"].includes(s.id))
    .map(
      (s) =>
        `INSERT OR IGNORE INTO sources (id, name, url, recipe, parser, position, enabled)
           SELECT ${[s.id, s.name, s.url, JSON.stringify(s.recipe, null, 2), s.parser ?? "rules"].map(quote).join(", ")},
             max(position) + 1, 0 FROM sources HAVING count(*) > 0;`,
    )
    .join("\n"),
];

export const SCHEMA_VERSION = MIGRATIONS.length;

export function openDb(path: string): DatabaseSync {
  const db = new DatabaseSync(path);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
  const row = db.prepare("PRAGMA user_version").get() as { user_version: number };
  for (let v = row.user_version; v < MIGRATIONS.length; v++) {
    db.exec(`BEGIN; ${MIGRATIONS[v]} PRAGMA user_version = ${v + 1}; COMMIT;`);
  }
  const count = db.prepare("SELECT count(*) AS n FROM sources").get() as { n: number };
  if (count.n === 0) {
    const insert = db.prepare(
      "INSERT INTO sources (id, name, url, recipe, parser, position, enabled) VALUES (?, ?, ?, ?, ?, ?, 0)",
    );
    DEFAULT_SOURCES.forEach((s, i) =>
      insert.run(s.id, s.name, s.url, JSON.stringify(s.recipe, null, 2), s.parser ?? "rules", i),
    );
  }
  return db;
}

export function openDataDb(): DatabaseSync {
  mkdirSync(config.dataDir, { recursive: true });
  mkdirSync(config.backupDir, { recursive: true });
  return openDb(join(config.dataDir, "events.db"));
}

export function setSetting(db: DatabaseSync, key: string, value: string): void {
  db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)").run(key, value);
}

export function readSetting(db: DatabaseSync, key: string): string | null {
  const row = db.prepare("SELECT value FROM settings WHERE key = ?").get(key) as
    { value: string } | undefined;
  return row?.value ?? null;
}

export function getSetting(db: DatabaseSync, key: string, create: () => string): string {
  const saved = readSetting(db, key);
  if (saved !== null) return saved;
  const value = create();
  db.prepare("INSERT INTO settings (key, value) VALUES (?, ?)").run(key, value);
  return value;
}
