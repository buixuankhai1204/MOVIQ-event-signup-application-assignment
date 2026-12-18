import process from "node:process";
import { createPool, requireDatabaseUrl, runSeed } from "../src/repository/pg/index.ts";

const pool = createPool(requireDatabaseUrl());
try {
  await runSeed(pool);
  process.stdout.write("seeded\n");
} finally {
  await pool.end();
}
