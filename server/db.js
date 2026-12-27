import fs from 'node:fs';
import path from 'node:path';
import { isProd } from './config.js';
let impl;
export let dbKind = '';
export async function connect() {
  if (impl) return;
  const url = process.env.DATABASE_URL;
  if (url) {
    const { default: pg } = await import('pg');
    const local = /localhost|127\.0\.0\.1/.test(url);
    const ca = process.env.DATABASE_CA;
    const clean = url.replace(/([?&])sslmode=[^&]*&?/, '$1').replace(/[?&]$/, '');
    // Supabase signs with its own CA. Without DATABASE_CA the link is encrypted but the server is not verified.
    const pool = new pg.Pool({
      connectionString: clean,
      max: 8,
      connectionTimeoutMillis: 10000,
      ssl: local ? false : ca ? { ca: ca.replace(/\\n/g, '\n') } : { rejectUnauthorized: false },
    });
    pool.on('error', (err) => console.error('db pool', err.message));
    pool.on('connect', (c) => c.on('error', () => {})); // a drop in the middle of a request fails that request, not the whole app
    dbKind = 'postgres';
    // Only opening the connection is retried. Nothing has run yet, so a retry can never repeat a write.
    const open = async () => {
      for (let i = 0; ; i++)
        try {
          return await pool.connect();
        } catch (err) {
          if (
            i >= 3 ||
            !['ENOTFOUND', 'EAI_AGAIN', 'ECONNRESET', 'ECONNREFUSED', 'ETIMEDOUT'].includes(err.code)
          )
            throw err;
          await new Promise((ok) => setTimeout(ok, 400 * 2 ** i));
        }
    };
    const run = async (s, p) => {
      const c = await open();
      let bad;
      try {
        return await c.query(s, p);
      } catch (err) {
        bad = err.code?.length === 5 ? undefined : err;
        throw err;
      } finally {
        c.release(bad);
      }
    };
    impl = {
      q: async (s, p) => (await run(s, p)).rows,
      exec: (s) => run(s),
      close: () => pool.end(),
      tx: async (fn) => {
        const c = await open();
        let bad;
        try {
          await c.query('begin');
          const r = await fn(async (s, p) => (await c.query(s, p)).rows);
          await c.query('commit');
          return r;
        } catch (err) {
          bad = err.code?.length === 5 || err.status ? undefined : err;
          if (!bad)
            await c.query('rollback').catch((e) => {
              bad = e;
            });
          throw err;
        } finally {
          c.release(bad);
        }
      },
    };
  } else {
    const { PGlite } = await import('@electric-sql/pglite');
    let dir;
    if (process.env.NODE_ENV !== 'test') {
      dir = path.join(process.env.DATA_DIR || '.data', 'pg');
      fs.mkdirSync(dir, { recursive: true });
    }
    const db = new PGlite(dir);
    dbKind = 'embedded';
    if (isProd)
      console.warn('DATABASE_URL is not set: using the embedded database. Connect Supabase before real use.');
    impl = {
      q: async (s, p) => (await db.query(s, p)).rows,
      exec: (s) => db.exec(s),
      close: () => db.close(),
      tx: (fn) => db.transaction((t) => fn(async (s, p) => (await t.query(s, p)).rows)),
    };
  }
}
export const q = (s, p = []) => impl.q(s, p);
export const one = async (s, p = []) => (await impl.q(s, p))[0];
export const tx = (fn) => impl.tx(fn);
export const close = async () => {
  await impl?.close();
  impl = undefined;
};
export const migrate = () => impl.exec(fs.readFileSync(new URL('../db/schema.sql', import.meta.url), 'utf8'));
