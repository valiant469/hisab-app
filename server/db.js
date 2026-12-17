import { createClient } from '@libsql/client';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function wrapExecutor(executor) {
  return {
    raw: executor,
    async exec(sql) {
      await executor.executeMultiple(sql);
    },
    async get(sql, args = []) {
      const res = await executor.execute({ sql, args });
      return res.rows[0] ? { ...res.rows[0] } : undefined;
    },
    async all(sql, args = []) {
      const res = await executor.execute({ sql, args });
      return res.rows.map((r) => ({ ...r }));
    },
    async run(sql, args = []) {
      const res = await executor.execute({ sql, args });
      return {
        lastInsertRowid: res.lastInsertRowid !== undefined ? Number(res.lastInsertRowid) : 0,
        changes: res.rowsAffected,
      };
    },
  };
}

export function createDb({ url, authToken } = {}) {
  let finalUrl = url || process.env.TURSO_DATABASE_URL;
  const finalToken = authToken || process.env.TURSO_AUTH_TOKEN;

  if (!finalUrl) {
    const dataDir = path.join(__dirname, '..', 'data');
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }
    const dbPath = process.env.HISAB_DB_PATH || path.join(dataDir, 'hisab.sqlite');
    finalUrl = `file:${path.resolve(dbPath)}`;
  }

  const client = createClient({
    url: finalUrl,
    ...(finalToken ? { authToken: finalToken } : {}),
  });

  const wrapped = wrapExecutor(client);
  return {
    ...wrapped,
    isRemote: !finalUrl.startsWith('file:'),
    async tx(fn) {
      const transaction = await client.transaction('write');
      try {
        const result = await fn(wrapExecutor(transaction));
        await transaction.commit();
        return result;
      } catch (err) {
        await transaction.rollback();
        throw err;
      }
    },
    close() {
      client.close();
    },
  };
}

export async function initSchema(db) {
  await db.exec(`
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      username TEXT UNIQUE,
      password_hash TEXT,
      upi_id TEXT DEFAULT '',
      avatar_color TEXT NOT NULL DEFAULT '#0f766e',
      is_guest INTEGER NOT NULL DEFAULT 0,
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS friendships (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      friend_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL,
      UNIQUE(user_id, friend_id)
    );

    CREATE TABLE IF NOT EXISTS groups (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      description TEXT DEFAULT '',
      invite_code TEXT NOT NULL UNIQUE,
      created_by INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS group_members (
      group_id INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      joined_at TEXT NOT NULL,
      PRIMARY KEY(group_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS expenses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      amount_paise INTEGER NOT NULL CHECK(amount_paise > 0),
      category TEXT NOT NULL DEFAULT 'Food & Drinks',
      expense_type TEXT NOT NULL DEFAULT 'shared' CHECK(expense_type IN ('personal', 'shared', 'iou')),
      split_mode TEXT NOT NULL DEFAULT 'equal' CHECK(split_mode IN ('equal', 'exact', 'percent', 'iou')),
      paid_by INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      group_id INTEGER REFERENCES groups(id) ON DELETE SET NULL,
      expense_date TEXT NOT NULL,
      notes TEXT DEFAULT '',
      created_by INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS expense_splits (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      expense_id INTEGER NOT NULL REFERENCES expenses(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      share_paise INTEGER NOT NULL CHECK(share_paise >= 0),
      UNIQUE(expense_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS settlements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      from_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      to_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      amount_paise INTEGER NOT NULL CHECK(amount_paise > 0),
      group_id INTEGER REFERENCES groups(id) ON DELETE SET NULL,
      method TEXT NOT NULL DEFAULT 'UPI',
      note TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'approved' CHECK(status IN ('pending', 'approved', 'rejected')),
      settled_at TEXT NOT NULL,
      created_by INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_expenses_paid_by ON expenses(paid_by);
    CREATE INDEX IF NOT EXISTS idx_expenses_group_id ON expenses(group_id);
    CREATE INDEX IF NOT EXISTS idx_splits_user_id ON expense_splits(user_id);
    CREATE INDEX IF NOT EXISTS idx_settlements_from ON settlements(from_user_id);
    CREATE INDEX IF NOT EXISTS idx_settlements_to ON settlements(to_user_id);
  `);

  const settlementCols = await db.all(`PRAGMA table_info(settlements)`);
  if (!settlementCols.some((c) => c.name === 'status')) {
    await db.exec(`ALTER TABLE settlements ADD COLUMN status TEXT NOT NULL DEFAULT 'approved'`);
  }
}
