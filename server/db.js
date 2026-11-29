'use strict';
const path = require('path');
const fs = require('fs');
const Database = require('better-sqlite3');

const DEFAULT_CATEGORIES = [
  { slug: 'food', name: 'Food & drink', kind: 'out', icon: 'food' },
  { slug: 'trans', name: 'Transport', kind: 'out', icon: 'trans' },
  { slug: 'shop', name: 'Shopping', kind: 'out', icon: 'shop' },
  { slug: 'bills', name: 'Bills & rent', kind: 'out', icon: 'bills' },
  { slug: 'fun', name: 'Fun', kind: 'out', icon: 'fun' },
  { slug: 'health', name: 'Health', kind: 'out', icon: 'health' },
  { slug: 'other_out', name: 'Other', kind: 'out', icon: 'other' },
  { slug: 'salary', name: 'Salary', kind: 'in', icon: 'salary' },
  { slug: 'other_in', name: 'Other income', kind: 'in', icon: 'other' }
];

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users(
  id INTEGER PRIMARY KEY,
  email TEXT UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL DEFAULT '',
  pw_salt BLOB, pw_hash BLOB,
  is_demo INTEGER NOT NULL DEFAULT 0,
  settings TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions(
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS accounts(
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  type TEXT NOT NULL CHECK(type IN ('bank','cash','credit_card','wallet')),
  opening_paise INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  UNIQUE(user_id, name COLLATE NOCASE)
);
CREATE TABLE IF NOT EXISTS categories(
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  slug TEXT NOT NULL,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('in','out')),
  icon TEXT NOT NULL DEFAULT 'other',
  UNIQUE(user_id, slug)
);
CREATE TABLE IF NOT EXISTS transactions(
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
  category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE RESTRICT,
  kind TEXT NOT NULL CHECK(kind IN ('in','out')),
  amount_paise INTEGER NOT NULL CHECK(amount_paise > 0 AND amount_paise <= 1000000000),
  note TEXT NOT NULL DEFAULT '',
  date TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER,
  token TEXT,
  UNIQUE(user_id, token)
);
CREATE INDEX IF NOT EXISTS tx_user_date ON transactions(user_id, deleted_at, date);
CREATE INDEX IF NOT EXISTS tx_account ON transactions(account_id);
CREATE TABLE IF NOT EXISTS budgets(
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
  month TEXT NOT NULL,
  limit_paise INTEGER NOT NULL CHECK(limit_paise > 0 AND limit_paise <= 1000000000),
  UNIQUE(user_id, category_id, month)
);
CREATE TABLE IF NOT EXISTS goals(
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  target_paise INTEGER NOT NULL CHECK(target_paise > 0 AND target_paise <= 1000000000),
  saved_paise INTEGER NOT NULL DEFAULT 0 CHECK(saved_paise >= 0),
  target_date TEXT,
  created_at INTEGER NOT NULL
);
`;

function open(file) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new Database(file);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.exec(SCHEMA);
  return db;
}

function seedCategories(db, userId) {
  const ins = db.prepare('INSERT OR IGNORE INTO categories(user_id,slug,name,kind,icon) VALUES(?,?,?,?,?)');
  for (const c of DEFAULT_CATEGORIES) ins.run(userId, c.slug, c.name, c.kind, c.icon);
}

module.exports = { open, seedCategories, DEFAULT_CATEGORIES };
