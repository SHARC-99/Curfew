import pg from 'pg';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from '../config.js';

const { Pool } = pg;
const __dirname = path.dirname(fileURLToPath(import.meta.url));

let mode = 'sqlite';
let pool = null;
let sqliteDb = null;

// Convert PostgreSQL-style $1, $2 params to SQLite ? params (preserving order & reuse)
function convertPgToSqlite(sql, params = []) {
  const ordered = [];
  const converted = sql.replace(/\$(\d+)/g, (_, numStr) => {
    const idx = Number(numStr) - 1;
    let val = params[idx];
    if (typeof val === 'boolean') val = val ? 1 : 0;
    if (val === undefined) val = null;
    ordered.push(val);
    return '?';
  });
  return { sql: converted, params: ordered };
}

export async function initDb() {
  if (config.databaseUrl) {
    mode = 'postgres';
    pool = new Pool({
      connectionString: config.databaseUrl,
      ssl: config.databaseUrl.includes('localhost') ? false : { rejectUnauthorized: false },
    });
    await pool.query('SELECT 1');
    console.log('[DB] Connected to PostgreSQL');
  } else {
    mode = 'sqlite';
    const { DatabaseSync } = await import('node:sqlite');
    const dbPath = path.resolve(__dirname, '../../curfew-local.db');
    sqliteDb = new DatabaseSync(dbPath);
    sqliteDb.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
    console.log(`[DB] Using local SQLite fallback at ${dbPath} (set DATABASE_URL for Neon PostgreSQL)`);
  }
}

export function getDbMode() {
  return mode;
}

export async function query(sql, params = []) {
  if (mode === 'postgres') {
    const res = await pool.query(sql, params);
    return res.rows;
  }
  const { sql: sqliteSql, params: sqliteParams } = convertPgToSqlite(sql, params);
  const stmt = sqliteDb.prepare(sqliteSql);
  const trimmed = sqliteSql.trim().toUpperCase();
  if (trimmed.startsWith('SELECT') || trimmed.includes('RETURNING')) {
    return stmt.all(...sqliteParams);
  }
  stmt.run(...sqliteParams);
  return [];
}

export async function queryOne(sql, params = []) {
  const rows = await query(sql, params);
  return rows[0] || null;
}

export async function execRaw(sql) {
  if (mode === 'postgres') {
    await pool.query(sql);
    return;
  }
  sqliteDb.exec(sql);
}

export async function closeDb() {
  if (pool) await pool.end();
  if (sqliteDb) sqliteDb.close();
}
