// The whole database is one SQLite file (data/manos.db by default).
// It is created and filled with the demo providers on first start.
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';

export type DB = DatabaseSync;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id            TEXT PRIMARY KEY,
  email         TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  is_guest      INTEGER NOT NULL DEFAULT 0,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash  TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS providers (
  id           TEXT PRIMARY KEY,
  name         TEXT NOT NULL,
  category     TEXT NOT NULL CHECK (category IN ('plumber','electrician','cleaner')),
  description  TEXT NOT NULL,
  photo_url    TEXT,
  lat          REAL NOT NULL,
  lng          REAL NOT NULL,
  city         TEXT NOT NULL DEFAULT 'Liverpool',
  price_from   REAL NOT NULL,
  languages    TEXT NOT NULL DEFAULT '["English"]',  -- JSON array
  services     TEXT NOT NULL DEFAULT '[]',           -- JSON array
  rating       REAL NOT NULL,
  review_count INTEGER NOT NULL,
  emergency    INTEGER NOT NULL DEFAULT 0,
  available    INTEGER NOT NULL DEFAULT 1,
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS bookings (
  id            TEXT PRIMARY KEY,
  user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider_id   TEXT NOT NULL REFERENCES providers(id),
  status        TEXT NOT NULL DEFAULT 'pending'
                CHECK (status IN ('pending','accepted','on_the_way','in_progress','completed','cancelled')),
  scheduled_for TEXT NOT NULL,
  address       TEXT NOT NULL,
  notes         TEXT,
  price         REAL,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS bookings_user_idx ON bookings (user_id, created_at);

CREATE TABLE IF NOT EXISTS chat_sessions (
  id              TEXT PRIMARY KEY,
  user_id         TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title           TEXT NOT NULL DEFAULT 'New chat',
  created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  last_message_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS messages (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id  TEXT NOT NULL REFERENCES chat_sessions(id) ON DELETE CASCADE,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role        TEXT NOT NULL CHECK (role IN ('user','assistant')),
  content     TEXT NOT NULL,
  ui          TEXT,  -- JSON: provider cards / booking / status the reply produced
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS messages_session_idx ON messages (session_id, id);
CREATE INDEX IF NOT EXISTS messages_user_idx ON messages (user_id, created_at);
`;

interface SeedProvider {
  name: string;
  category: string;
  description: string;
  photo_url: string;
  lat: number;
  lng: number;
  price_from: number;
  languages: string[];
  rating: number;
  review_count: number;
  emergency: boolean;
  available: boolean;
}

/** Opens (and if needed creates + seeds) the database. Pass ':memory:' for tests. */
export function openDb(file = process.env.DATABASE_FILE ?? join(process.cwd(), 'data', 'manos.db')): DB {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  db.exec(SCHEMA);
  seedProviders(db);
  return db;
}

function seedProviders(db: DB) {
  const seedPath = join(import.meta.dirname, 'providers.seed.json');
  const rows = JSON.parse(readFileSync(seedPath, 'utf8')) as SeedProvider[];
  const { n } = db.prepare('SELECT COUNT(*) AS n FROM providers').get() as { n: number };
  if (n > 0) {
    // Existing database: keep seeded providers' photos in step with the seed file.
    const update = db.prepare('UPDATE providers SET photo_url = ? WHERE name = ? AND (photo_url IS NOT ?)');
    for (const p of rows) update.run(p.photo_url, p.name, p.photo_url);
    return;
  }
  const insert = db.prepare(`
    INSERT INTO providers (id, name, category, description, photo_url, lat, lng, price_from, languages,
                           rating, review_count, emergency, available)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  db.exec('BEGIN');
  for (const p of rows) {
    insert.run(randomUUID(), p.name, p.category, p.description, p.photo_url, p.lat, p.lng, p.price_from,
      JSON.stringify(p.languages), p.rating, p.review_count, p.emergency ? 1 : 0, p.available ? 1 : 0);
  }
  db.exec('COMMIT');
}

// ── Row helpers ─────────────────────────────────────────────

export interface ProviderRow {
  id: string;
  name: string;
  category: string;
  description: string;
  photo_url: string | null;
  lat: number;
  lng: number;
  city: string;
  price_from: number;
  languages: string;
  services: string;
  rating: number;
  review_count: number;
  emergency: number;
  available: number;
  created_at: string;
}

export interface Provider extends Omit<ProviderRow, 'languages' | 'services' | 'emergency' | 'available'> {
  languages: string[];
  services: string[];
  emergency: boolean;
  available: boolean;
  distance_km?: number;
}

export function toProvider(row: ProviderRow): Provider {
  return {
    ...row,
    languages: JSON.parse(row.languages),
    services: JSON.parse(row.services),
    emergency: row.emergency === 1,
    available: row.available === 1,
  };
}

/** Great-circle distance in km. */
export function distanceKm(lat1: number, lng1: number, lat2: number, lng2: number) {
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLng = (lng2 - lng1) * rad;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}
