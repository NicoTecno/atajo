import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export interface LinkRow {
  id: number;
  slug: string;
  url: string;
  password_hash: string | null;
  manage_hash: string;
  created_at: number;
  expires_at: number | null;
}

export interface NewClick {
  ts: number;
  country: string;
  device: string;
  browser: string;
  os: string;
  referrer: string;
  isBot: boolean;
}

export type Dimension = 'country' | 'device' | 'browser' | 'os' | 'referrer';

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS links (
    id            INTEGER PRIMARY KEY,
    slug          TEXT NOT NULL UNIQUE,
    url           TEXT NOT NULL,
    password_hash TEXT,
    manage_hash   TEXT NOT NULL,
    created_at    INTEGER NOT NULL,
    expires_at    INTEGER
  ) STRICT;

  -- No se guarda la IP ni el user-agent: solo los datos agregables.
  CREATE TABLE IF NOT EXISTS clicks (
    id       INTEGER PRIMARY KEY,
    link_id  INTEGER NOT NULL REFERENCES links(id) ON DELETE CASCADE,
    ts       INTEGER NOT NULL,
    country  TEXT NOT NULL,
    device   TEXT NOT NULL,
    browser  TEXT NOT NULL,
    os       TEXT NOT NULL,
    referrer TEXT NOT NULL,
    is_bot   INTEGER NOT NULL
  ) STRICT;

  CREATE INDEX IF NOT EXISTS clicks_link_ts ON clicks(link_id, ts);
`;

export function openStore(path: string) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 3000;');
  db.exec(SCHEMA);

  const insertLink = db.prepare(`
    INSERT INTO links (slug, url, password_hash, manage_hash, created_at, expires_at)
    VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(slug) DO NOTHING
  `);
  const findLink = db.prepare('SELECT * FROM links WHERE slug = ?');
  const deleteLink = db.prepare('DELETE FROM links WHERE id = ?');
  const insertClick = db.prepare(`
    INSERT INTO clicks (link_id, ts, country, device, browser, os, referrer, is_bot)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const totals = db.prepare(`
    SELECT COUNT(*) FILTER (WHERE is_bot = 0) AS total,
           COUNT(*) FILTER (WHERE is_bot = 0 AND ts >= ?) AS period,
           COUNT(*) FILTER (WHERE is_bot = 1 AND ts >= ?) AS bots,
           MAX(ts) FILTER (WHERE is_bot = 0) AS last
    FROM clicks WHERE link_id = ?
  `);
  // Agrupado por cuarto de hora para poder repartir por día en cualquier zona horaria.
  const slots = db.prepare(`
    SELECT ts / 900000 AS slot, COUNT(*) AS clicks
    FROM clicks WHERE link_id = ? AND is_bot = 0 AND ts >= ?
    GROUP BY slot
  `);
  const breakdown = (column: Dimension) =>
    db.prepare(`
      SELECT ${column} AS key, COUNT(*) AS clicks
      FROM clicks WHERE link_id = ? AND is_bot = 0 AND ts >= ?
      GROUP BY ${column} ORDER BY clicks DESC, key LIMIT 50
    `);
  const breakdowns = {
    country: breakdown('country'),
    device: breakdown('device'),
    browser: breakdown('browser'),
    os: breakdown('os'),
    referrer: breakdown('referrer'),
  };

  return {
    /** Devuelve false si el slug ya existe. */
    createLink(link: Omit<LinkRow, 'id'>): boolean {
      const result = insertLink.run(
        link.slug,
        link.url,
        link.password_hash,
        link.manage_hash,
        link.created_at,
        link.expires_at,
      );
      return result.changes === 1;
    },
    findLink(slug: string): LinkRow | undefined {
      return findLink.get(slug) as LinkRow | undefined;
    },
    deleteLink(id: number): void {
      deleteLink.run(id);
    },
    recordClick(linkId: number, c: NewClick): void {
      insertClick.run(linkId, c.ts, c.country, c.device, c.browser, c.os, c.referrer, c.isBot ? 1 : 0);
    },
    totals(linkId: number, since: number) {
      return totals.get(since, since, linkId) as {
        total: number;
        period: number;
        bots: number;
        last: number | null;
      };
    },
    slots(linkId: number, since: number) {
      return slots.all(linkId, since) as unknown as { slot: number; clicks: number }[];
    },
    breakdown(dimension: Dimension, linkId: number, since: number) {
      return breakdowns[dimension]
        .all(linkId, since)
        .map((r) => ({ key: String(r.key), clicks: Number(r.clicks) }));
    },
    close(): void {
      db.close();
    },
  };
}

export type Store = ReturnType<typeof openStore>;
