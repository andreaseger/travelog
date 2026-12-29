import { Database } from "bun:sqlite";
import { drizzle } from "drizzle-orm/bun-sqlite";
import { migrate } from "drizzle-orm/bun-sqlite/migrator";
import * as tables from "./schema/index.ts";
import { copyBefore } from "./copy-before.ts";
import { idea } from "./idea.ts";

/** The tables, and `idea`: an Idea on a Trip with what all Trips share about it. */
const schema = { ...tables, idea };

export const MIGRATIONS_FOLDER = new URL("../drizzle", import.meta.url).pathname;

/** Opens (or creates) a SQLite database and applies pending migrations. Use ":memory:" in tests. */
export function openDb(path: string, migrationsFolder = MIGRATIONS_FOLDER) {
  const client = new Database(path, { create: true, strict: true, safeIntegers: true });
  client.exec("PRAGMA journal_mode = WAL;");
  client.exec("PRAGMA foreign_keys = ON;");
  client.exec("PRAGMA busy_timeout = 5000;");
  copyBefore(client, path, migrationsFolder);
  const db = drizzle({ client, relations: tables.relations });
  migrate(db, { migrationsFolder });
  return db;
}

export type Db = ReturnType<typeof openDb>;
export { schema };
