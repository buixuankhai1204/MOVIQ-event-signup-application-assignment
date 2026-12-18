import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type pg from "pg";

const DB_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../db");
export const MIGRATIONS_DIR = path.join(DB_DIR, "migrations");
export const SEED_FILE = path.join(DB_DIR, "seed.sql");

export function splitMigration(sql: string): { up: string; down: string } {
  const upAt = sql.search(/^-- up\s*$/m);
  const downAt = sql.search(/^-- down\s*$/m);
  if (upAt < 0 || downAt < upAt) throw new Error("migration needs '-- up' then '-- down' sections");
  return {
    up: sql.slice(upAt, downAt).replace(/^-- up\s*$/m, ""),
    down: sql.slice(downAt).replace(/^-- down\s*$/m, ""),
  };
}

export async function runMigrations(pool: pg.Pool, dir = MIGRATIONS_DIR): Promise<string[]> {
  await pool.query("CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())");
  const files = (await readdir(dir)).filter((file) => /^\d{4}_.+\.sql$/.test(file)).sort();
  const applied: string[] = [];
  for (const file of files) {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(727274)");
      const done = await client.query("SELECT 1 FROM schema_migrations WHERE name = $1", [file]);
      if (done.rowCount === 0) {
        const { up } = splitMigration(await readFile(path.join(dir, file), "utf8"));
        await client.query(up);
        await client.query("INSERT INTO schema_migrations (name) VALUES ($1)", [file]);
        applied.push(file);
      }
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }
  return applied;
}

export async function runSeed(pool: pg.Pool, file = SEED_FILE): Promise<void> {
  await pool.query(await readFile(file, "utf8"));
}
