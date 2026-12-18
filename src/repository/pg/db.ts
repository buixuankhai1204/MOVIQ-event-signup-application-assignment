import pg from "pg";

export type Queryable = Pick<pg.Pool, "query">;

export function createPool(connectionString: string): pg.Pool {
  return new pg.Pool({ connectionString });
}

export function requireDatabaseUrl(name: "DATABASE_URL" | "TEST_DATABASE_URL" = "DATABASE_URL"): string {
  const url = process.env[name];
  if (!url) throw new Error(`${name} is not set`);
  return url;
}
