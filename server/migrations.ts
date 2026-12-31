/**
 * Each entry runs once, in order. Append only: PRAGMA user_version counts how many have run, and
 * tests/migrations.test.ts knows the text of each. Written as text, so that what an old one does
 * never depends on the code around it.
 */
export const MIGRATIONS = [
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
  String.raw`INSERT OR IGNORE INTO sources (id, name, url, recipe, position, enabled)
           SELECT 'ticketline-tema', 'TEMA Oliveira de Azeméis', 'https://www.ticketline.pt/salas/sala/210', '{
  "item": "#eventos .events_list > li:not(:has(a[href^=\"/assinatura/\"]))",
  "key": {
    "prefix": "ticketline-210",
    "regex": "-(\\d+)$"
  },
  "fields": {
    "title": ".title",
    "url": {
      "sel": "a[itemprop=url]",
      "attr": "href"
    },
    "venue": {
      "const": "TEMA - Teatro Municipal de Oliveira de Azeméis"
    },
    "city": {
      "const": "Oliveira de Azeméis"
    },
    "image": {
      "sel": ".thumb img",
      "attr": "data-src-original"
    }
  },
  "exclude": [
    {
      "field": "title",
      "regex": "\\b(vouchers?|cheque[- ]oferta|cart(ão|ões)[- ]presente|packs?|perlim|pista de gelo|bilhete museu)\\b"
    },
    {
      "field": "title",
      "regex": "^cinema \\p{L}+ 20\\d\\d\\b"
    }
  ],
  "detail": {
    "date": [
      {
        "sel": "#sessoes li:contains(\"Oliveira De Azeméis\") [itemprop=startDate]",
        "attr": "content"
      },
      {
        "sel": "script[data-name=calendar-data]",
        "regex": "\"startDate\":(\\d{10})",
        "all": true
      }
    ],
    "description": "#sinopse .text",
    "price": "#sessoes li:contains(\"Oliveira De Azeméis\") .price_range > span[itemprop=lowPrice]",
    "category": ".event_detail .metadata .tags_list",
    "follow": {
      "sel": "#sessoes .aggregators li:contains(\"Oliveira De Azeméis\") a[itemprop=url]:not([href*=\"/sessao/\"])",
      "attr": "href"
    }
  }
}',
             max(position) + 1, 0 FROM sources HAVING count(*) > 0;
INSERT OR IGNORE INTO sources (id, name, url, recipe, position, enabled)
           SELECT 'ticketline-messias', 'Cineteatro Messias', 'https://www.ticketline.pt/salas/sala/3277', '{
  "item": "#eventos .events_list > li:not(:has(a[href^=\"/assinatura/\"]))",
  "key": {
    "prefix": "ticketline-3277",
    "regex": "-(\\d+)$"
  },
  "fields": {
    "title": ".title",
    "url": {
      "sel": "a[itemprop=url]",
      "attr": "href"
    },
    "venue": {
      "const": "Cineteatro Messias"
    },
    "city": {
      "const": "Mealhada"
    },
    "image": {
      "sel": ".thumb img",
      "attr": "data-src-original"
    }
  },
  "exclude": [
    {
      "field": "title",
      "regex": "\\b(vouchers?|cheque[- ]oferta|cart(ão|ões)[- ]presente|packs?|perlim|pista de gelo|bilhete museu)\\b"
    },
    {
      "field": "title",
      "regex": "^cinema \\p{L}+ 20\\d\\d\\b"
    }
  ],
  "detail": {
    "date": [
      {
        "sel": "#sessoes li:contains(\"Cineteatro Messias\") [itemprop=startDate]",
        "attr": "content"
      },
      {
        "sel": "script[data-name=calendar-data]",
        "regex": "\"startDate\":(\\d{10})",
        "all": true
      }
    ],
    "description": "#sinopse .text",
    "price": "#sessoes li:contains(\"Cineteatro Messias\") .price_range > span[itemprop=lowPrice]",
    "category": ".event_detail .metadata .tags_list",
    "follow": {
      "sel": "#sessoes .aggregators li:contains(\"Cineteatro Messias\") a[itemprop=url]:not([href*=\"/sessao/\"])",
      "attr": "href"
    }
  }
}',
             max(position) + 1, 0 FROM sources HAVING count(*) > 0;
INSERT OR IGNORE INTO sources (id, name, url, recipe, position, enabled)
           SELECT 'ticketline-estaleiro', 'Estaleiro Teatral de Aveiro', 'https://www.ticketline.pt/salas/sala/3702', '{
  "item": "#eventos .events_list > li:not(:has(a[href^=\"/assinatura/\"]))",
  "key": {
    "prefix": "ticketline-3702",
    "regex": "-(\\d+)$"
  },
  "fields": {
    "title": ".title",
    "url": {
      "sel": "a[itemprop=url]",
      "attr": "href"
    },
    "venue": {
      "const": "Estaleiro Teatral de Aveiro"
    },
    "city": {
      "const": "Aveiro"
    },
    "image": {
      "sel": ".thumb img",
      "attr": "data-src-original"
    }
  },
  "exclude": [
    {
      "field": "title",
      "regex": "\\b(vouchers?|cheque[- ]oferta|cart(ão|ões)[- ]presente|packs?|perlim|pista de gelo|bilhete museu)\\b"
    },
    {
      "field": "title",
      "regex": "^cinema \\p{L}+ 20\\d\\d\\b"
    }
  ],
  "detail": {
    "date": [
      {
        "sel": "#sessoes li:contains(\"Estaleiro Teatral\") [itemprop=startDate]",
        "attr": "content"
      },
      {
        "sel": "script[data-name=calendar-data]",
        "regex": "\"startDate\":(\\d{10})",
        "all": true
      }
    ],
    "description": "#sinopse .text",
    "price": "#sessoes li:contains(\"Estaleiro Teatral\") .price_range > span[itemprop=lowPrice]",
    "category": ".event_detail .metadata .tags_list",
    "follow": {
      "sel": "#sessoes .aggregators li:contains(\"Estaleiro Teatral\") a[itemprop=url]:not([href*=\"/sessao/\"])",
      "attr": "href"
    }
  }
}',
             max(position) + 1, 0 FROM sources HAVING count(*) > 0;
INSERT OR IGNORE INTO sources (id, name, url, recipe, position, enabled)
           SELECT 'ticketline-quartel-das-artes', 'Quartel das Artes', 'https://www.ticketline.pt/salas/sala/2639', '{
  "item": "#eventos .events_list > li:not(:has(a[href^=\"/assinatura/\"]))",
  "key": {
    "prefix": "ticketline-2639",
    "regex": "-(\\d+)$"
  },
  "fields": {
    "title": ".title",
    "url": {
      "sel": "a[itemprop=url]",
      "attr": "href"
    },
    "venue": {
      "const": "Quartel das Artes"
    },
    "city": {
      "const": "Oliveira do Bairro"
    },
    "image": {
      "sel": ".thumb img",
      "attr": "data-src-original"
    }
  },
  "exclude": [
    {
      "field": "title",
      "regex": "\\b(vouchers?|cheque[- ]oferta|cart(ão|ões)[- ]presente|packs?|perlim|pista de gelo|bilhete museu)\\b"
    },
    {
      "field": "title",
      "regex": "^cinema \\p{L}+ 20\\d\\d\\b"
    }
  ],
  "detail": {
    "date": [
      {
        "sel": "#sessoes li:contains(\"Quartel Das Artes\") [itemprop=startDate]",
        "attr": "content"
      },
      {
        "sel": "script[data-name=calendar-data]",
        "regex": "\"startDate\":(\\d{10})",
        "all": true
      }
    ],
    "description": "#sinopse .text",
    "price": "#sessoes li:contains(\"Quartel Das Artes\") .price_range > span[itemprop=lowPrice]",
    "category": ".event_detail .metadata .tags_list",
    "follow": {
      "sel": "#sessoes .aggregators li:contains(\"Quartel Das Artes\") a[itemprop=url]:not([href*=\"/sessao/\"])",
      "attr": "href"
    }
  }
}',
             max(position) + 1, 0 FROM sources HAVING count(*) > 0;
INSERT OR IGNORE INTO sources (id, name, url, recipe, position, enabled)
           SELECT 'ticketline-teatro-aveirense', 'Teatro Aveirense on Ticketline', 'https://www.ticketline.pt/salas/sala/117', '{
  "item": "#eventos .events_list > li:not(:has(a[href^=\"/assinatura/\"]))",
  "key": {
    "prefix": "ticketline-117",
    "regex": "-(\\d+)$"
  },
  "fields": {
    "title": ".title",
    "url": {
      "sel": "a[itemprop=url]",
      "attr": "href"
    },
    "venue": {
      "const": "Teatro Aveirense"
    },
    "city": {
      "const": "Aveiro"
    },
    "image": {
      "sel": ".thumb img",
      "attr": "data-src-original"
    }
  },
  "exclude": [
    {
      "field": "title",
      "regex": "\\b(vouchers?|cheque[- ]oferta|cart(ão|ões)[- ]presente|packs?|perlim|pista de gelo|bilhete museu)\\b"
    },
    {
      "field": "title",
      "regex": "^cinema \\p{L}+ 20\\d\\d\\b"
    }
  ],
  "detail": {
    "date": [
      {
        "sel": "#sessoes li:contains(\"Teatro Aveirense\") [itemprop=startDate]",
        "attr": "content"
      },
      {
        "sel": "script[data-name=calendar-data]",
        "regex": "\"startDate\":(\\d{10})",
        "all": true
      }
    ],
    "description": "#sinopse .text",
    "price": "#sessoes li:contains(\"Teatro Aveirense\") .price_range > span[itemprop=lowPrice]",
    "category": ".event_detail .metadata .tags_list",
    "follow": {
      "sel": "#sessoes .aggregators li:contains(\"Teatro Aveirense\") a[itemprop=url]:not([href*=\"/sessao/\"])",
      "attr": "href"
    }
  }
}',
             max(position) + 1, 0 FROM sources HAVING count(*) > 0;`,
  // An endDate is now the time a show ends, except where the rules say otherwise.
  `UPDATE sources SET recipe = json_pretty(json_set(recipe, '$.endDateIsShow', json('true')), '  ')
     WHERE json_valid(recipe) AND (url LIKE '%bol.pt/%' OR json_extract(recipe, '$.key.prefix') = 'bol');`,
  // Ílhavo's town hall and newspaper, off as well.
  String.raw`INSERT OR IGNORE INTO sources (id, name, url, recipe, parser, position, enabled)
           SELECT 'cm-ilhavo', 'Município de Ílhavo: Agenda', 'https://www.cm-ilhavo.pt/municipio/comunicacao/eventos', '{
  "item": "li:has(> .linl_block a[href*=\"/eventos/evento/\"])",
  "key": {
    "prefix": "cm-ilhavo",
    "regex": "/evento/([^/?]+)"
  },
  "next": {
    "sel": ".pagination .next_page a",
    "attr": "href"
  },
  "fields": {
    "title": ".linl_hidden",
    "url": {
      "sel": "a.linl_overlay",
      "attr": "href"
    },
    "city": {
      "const": "Ílhavo"
    },
    "date": ".dates",
    "summary": ".summary",
    "image": {
      "sel": ".thumbnail img",
      "attr": "src"
    }
  },
  "exclude": [
    {
      "field": "title",
      "regex": "^(visita (à casa gafanhoa|ao farol da barra)|dia aberto no )"
    }
  ],
  "detail": {
    "date": {
      "sel": "var.atc_date_start",
      "regex": "^(\\S+(?: (?!00:00:00)\\S+)?)"
    },
    "venue": "var.atc_location",
    "description": ".text.widget_field",
    "image": {
      "sel": ".image.widget_field img",
      "attr": "src"
    }
  }
}', 'rules',
             max(position) + 1, 0 FROM sources HAVING count(*) > 0;
INSERT OR IGNORE INTO sources (id, name, url, recipe, parser, position, enabled)
           SELECT 'o-ilhavense', 'O Ilhavense', 'https://oilhavense.com/feed/', '{}', 'ai',
             max(position) + 1, 0 FROM sources HAVING count(*) > 0;`,
  // Who is signed in to the admin area. The id is a hash of the cookie, never the cookie itself.
  `CREATE TABLE admin_sessions (
     id TEXT PRIMARY KEY,
     who TEXT NOT NULL,
     method TEXT NOT NULL,
     depends TEXT NOT NULL,
     device TEXT NOT NULL,
     ip TEXT NOT NULL,
     at TEXT NOT NULL,
     until TEXT NOT NULL
   );`,
];
