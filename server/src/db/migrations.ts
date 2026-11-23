import type Database from "better-sqlite3";

export interface Migration {
  id: number;
  name: string;
  up: (db: Database.Database) => void;
}

export const migrations: Migration[] = [
  {
    id: 1,
    name: "001_initial_schema",
    up: (db: Database.Database) => {
      db.exec(`
        CREATE TABLE IF NOT EXISTS users (
          id TEXT PRIMARY KEY,
          username TEXT UNIQUE NOT NULL,
          password_hash TEXT NOT NULL,
          created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS invite_codes (
          code TEXT PRIMARY KEY,
          created_by TEXT REFERENCES users(id),
          used_by TEXT REFERENCES users(id),
          created_at TEXT NOT NULL,
          used_at TEXT
        );

        CREATE TABLE IF NOT EXISTS contacts (
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          contact_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          created_at TEXT NOT NULL,
          PRIMARY KEY (user_id, contact_id)
        );

        CREATE INDEX IF NOT EXISTS idx_users_username ON users(username);
        CREATE INDEX IF NOT EXISTS idx_invite_codes_created_by ON invite_codes(created_by);
        CREATE INDEX IF NOT EXISTS idx_invite_codes_used_by ON invite_codes(used_by);
        CREATE INDEX IF NOT EXISTS idx_contacts_user_id ON contacts(user_id);
        CREATE INDEX IF NOT EXISTS idx_contacts_contact_id ON contacts(contact_id);
      `);
    }
  },
  {
    id: 2,
    name: "002_devices",
    up: (db: Database.Database) => {
      // Push notification tokens (one row per app install / browser).
      // A token belongs to exactly one user: re-registering it moves it.
      db.exec(`
        CREATE TABLE IF NOT EXISTS devices (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          platform TEXT NOT NULL CHECK (platform IN ('android', 'ios', 'web')),
          token TEXT NOT NULL UNIQUE,
          created_at TEXT NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_devices_user_id ON devices(user_id);
      `);
    }
  }
];

export function runMigrations(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS _migrations (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );
  `);

  const appliedRows = db.prepare("SELECT id FROM _migrations").all() as { id: number }[];
  const appliedIds = new Set(appliedRows.map((r) => r.id));

  for (const migration of migrations) {
    if (!appliedIds.has(migration.id)) {
      const applyTx = db.transaction(() => {
        migration.up(db);
        db.prepare(
          "INSERT INTO _migrations (id, name, applied_at) VALUES (?, ?, ?)"
        ).run(migration.id, migration.name, new Date().toISOString());
      });
      applyTx();
    }
  }
}
