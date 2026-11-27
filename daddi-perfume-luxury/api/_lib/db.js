import { neon } from '@neondatabase/serverless';

const url = process.env.DATABASE_URL || process.env.POSTGRES_URL || process.env.POSTGRES_URL_NON_POOLING;
let sql;

// Run a query using "?" placeholders (converted to $1, $2 ...) and return the rows.
export async function q(text, params = []) {
  if (!url) throw new Error('Database is not connected (DATABASE_URL is missing)');
  sql ||= neon(url);
  let i = 0;
  return sql.query(text.replace(/\?/g, () => '$' + ++i), params);
}
export const one = async (text, params) => (await q(text, params))[0] || null;

// Tables are created automatically on the first request (safe to run repeatedly).
let ready;
export function init() {
  ready ||= (async () => {
    const stmts = [
      `CREATE TABLE IF NOT EXISTS products (
        id TEXT PRIMARY KEY, seq BIGSERIAL, name TEXT NOT NULL, price INTEGER NOT NULL DEFAULT 0,
        category TEXT NOT NULL DEFAULT 'Homme', description TEXT NOT NULL DEFAULT '',
        sold_out INTEGER NOT NULL DEFAULT 0, image TEXT NOT NULL, size TEXT NOT NULL DEFAULT '')`,
      `CREATE TABLE IF NOT EXISTS orders (
        id TEXT PRIMARY KEY, seq BIGSERIAL, day TEXT NOT NULL, product_id TEXT, product_name TEXT NOT NULL,
        size TEXT NOT NULL DEFAULT '', price INTEGER NOT NULL, qty INTEGER NOT NULL, name TEXT NOT NULL,
        phone TEXT NOT NULL, wilaya TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', commune TEXT NOT NULL DEFAULT '',
        delivery INTEGER, dtype TEXT NOT NULL DEFAULT 'home', status TEXT NOT NULL DEFAULT 'new')`,
      `CREATE TABLE IF NOT EXISTS events (day TEXT NOT NULL, vid TEXT NOT NULL)`,
      `CREATE INDEX IF NOT EXISTS ev_day ON events(day)`,
      `CREATE INDEX IF NOT EXISTS or_day ON orders(day)`,
      `CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL DEFAULT '')`,
      `CREATE TABLE IF NOT EXISTS images (name TEXT PRIMARY KEY, type TEXT NOT NULL, data TEXT NOT NULL)`,
    ];
    for (const s of stmts) await q(s);
  })().catch(e => { ready = null; throw e; });
  return ready;
}
