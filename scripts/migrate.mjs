import process from "node:process";
import { createPool, requireDatabaseUrl, runMigrations } from "../src/repository/pg/index.ts";

const pool = createPool(requireDatabaseUrl());
try {
  const applied = await runMigrations(pool);
  process.stdout.write((applied.length > 0 ? `applied: ${applied.join(", ")}` : "no pending migrations") + "\n");
} finally {
  await pool.end();
}
