import { readFileSync } from "node:fs";
import type { DatabaseSync } from "node:sqlite";
import { logAdmin } from "../../server/audit.ts";
import { lisbonNow } from "../../server/env.ts";
import { addDays } from "../../server/scrape/dates.ts";
import { saveSiteInfo } from "../../server/site.ts";
import type { About } from "../../shared/schemas.ts";
import type { Category, ChangeLog, Fame, Session, Status } from "../../shared/types.ts";

interface Show {
  title: string;
  category: Category;
  venue: string;
  city: string;
  sessions: Session[];
  status?: Status;
  subtitle?: string;
  price?: string;
  description?: string;
  about?: About;
  poster?: boolean;
  isNew?: boolean;
}

const fame = (level: Fame["level"], name: string): Fame => ({
  level,
  name,
  what: { en: "made-up musician", pt: "músico inventado" },
  url: { en: "https://example.org/en", pt: "https://example.org/pt" },
  languages: level * 5,
  views: level * 300,
});

/** Events that nobody plays, one of each kind that looks different on a page. */
export function seed(db: DatabaseSync): void {
  const today = lisbonNow().slice(0, 10);
  const day = (n: number, time = "") => addDays(today, n) + (time && `T${time}`);
  const teatro = { venue: "Teatro Inventado", city: "Aveiro" };
  const shows: Show[] = [
    {
      ...teatro,
      title: "Fado & Outras Coisas",
      subtitle: "Maria Exemplo",
      category: "music",
      sessions: [{ start: day(2, "21:30"), room: "Sala Principal" }],
      status: "on_sale",
      price: "12.5",
      description: "Um concerto de fado que não existe.\n\nCom Maria Exemplo e convidados.",
      about: {
        en: "A fado concert.",
        pt: "Um concerto de fado.",
        known: [fame(3, "Maria Exemplo")],
      },
      poster: true,
      isNew: true,
    },
    {
      ...teatro,
      title: "Uma Comédia com um Título Muito Comprido, para Ver se Ainda Cabe no Ecrã do Telefone",
      category: "comedy",
      sessions: [
        { start: day(3, "19:00") },
        { start: day(4, "21:30") },
        { start: day(5, "21:30"), newSince: day(-1) },
      ],
      status: "sold_out",
      price: "20",
      about: { en: null, pt: null, known: [fame(2, "João Exemplo")] },
    },
    {
      title: "Aveiro em Fotografias",
      venue: "Museu Inventado",
      city: "Ílhavo",
      category: "exhibitions",
      sessions: [{ start: day(-10), end: day(25) }],
      price: "0",
      about: { en: null, pt: null, known: [fame(1, "Ana Exemplo")] },
    },
    {
      ...teatro,
      title: "Fora de Época",
      category: "dance",
      sessions: [{ start: day(200, "21:30") }],
    },
  ];
  for (let n = 0; n < 24; n++) {
    shows.push({
      title: `Espetáculo ${n + 1}`,
      venue: `Sala ${(n % 5) + 1}`,
      city: n % 2 ? "Aveiro" : "Ovar",
      category: n % 3 ? "music" : "theatre",
      sessions: [{ start: day(n * 3, n % 4 ? "21:30" : "") }],
      description: "Um espetáculo inventado para ver como fica a página.",
    });
  }

  const event = db.prepare(
    `INSERT INTO events (id, key, title, subtitle, venue, city, category, description, url, price,
       status, sessions, last_date, listed_dates, first_seen, announced_at, about)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'https://example.org/evento', ?, ?, ?, ?, '[]', ?, ?, ?)`,
  );
  const listed = db.prepare("INSERT INTO event_sources (event_id, source_id) VALUES (?, ?)");
  shows.forEach((show, i) => {
    const last = show.sessions
      .map((s) => (s.end ?? s.start).slice(0, 10))
      .sort()
      .at(-1);
    event.run(
      i + 1,
      `made-up:${i}`,
      show.title,
      show.subtitle ?? null,
      show.venue,
      show.city,
      show.category,
      show.description ?? null,
      show.price ?? null,
      show.status ?? "unknown",
      JSON.stringify(show.sessions),
      last ?? today,
      day(show.isNew ? -1 : -20),
      show.isNew ? day(-1) : null,
      show.about ? JSON.stringify(show.about) : null,
    );
    listed.run(i + 1, i % 2 ? "bol_agueda" : "teatroaveirense");
    if (show.poster) {
      db.prepare("INSERT INTO posters (event_id, source_url, type, data) VALUES (?, '', ?, ?)").run(
        i + 1,
        "image/png",
        readFileSync("public/icon-192.png"),
      );
    }
  });

  db.exec("UPDATE sources SET enabled = 1 WHERE id IN ('teatroaveirense', 'bol_agueda')");
  const changes = (change: Partial<ChangeLog>) =>
    JSON.stringify({
      new: [],
      returned: [],
      soldOut: [],
      onSale: [],
      moved: [],
      gone: [],
      ...change,
    });
  const reading = db.prepare(
    `INSERT INTO runs (id, trigger, started_at, finished_at, status) VALUES (?, 'schedule', ?, ?, ?)`,
  );
  const source = db.prepare(
    `INSERT INTO run_sources (run_id, source_id, source_name, started_at, ok, via, ms, listed, error,
       warnings, changes, change_count) VALUES (?, ?, ?, ?, ?, 'direct', 1200, 14, ?, ?, ?, ?)`,
  );
  for (const n of [1, 2, 3]) {
    const at = new Date(Date.now() - (4 - n) * 86_400_000).toISOString();
    const failed = n === 2;
    reading.run(n, at, at, failed ? "partial" : "ok");
    source.run(
      n,
      "teatroaveirense",
      "Teatro Aveirense",
      at,
      1,
      null,
      "[]",
      changes({ new: ["Fado & Outras Coisas"] }),
      1,
    );
    source.run(
      n,
      "bol_agueda",
      "Centro de Artes de Águeda",
      at,
      failed ? 0 : 1,
      failed ? "The site answered HTTP 500" : null,
      '["No details for \\"Espetáculo 3\\": fetch failed. https://example.org/evento"]',
      changes({}),
      0,
    );
  }

  saveSiteInfo(db, { name: "Ribalta de teste", area: "Aveiro", owner: "Alguém" });
  db.prepare("INSERT INTO visits (day, visitor, views) VALUES (?, 'a', 3), (?, 'b', 5)").run(
    today,
    day(-3),
  );
  const who = { who: "admin", ip: "10.0.0.1" };
  logAdmin(db, { ...who, type: "source", failed: false, what: "Turned on Teatro Aveirense" });
  logAdmin(db, {
    who: null,
    ip: "10.0.0.2",
    type: "sign-in",
    failed: true,
    what: "Wrong password",
  });
}
