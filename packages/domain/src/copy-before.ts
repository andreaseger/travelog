import type { Database } from "bun:sqlite";
import { existsSync, readdirSync, renameSync, rmSync } from "node:fs";

/**
 * Copies a database that is about to be migrated to "<path>.before-<migration>", so that going back
 * to the version before is starting it on the copy. One copy for each upgrade; a copy that is there
 * already is from the first try and stays. Throws when it can't be written: nothing is migrated then.
 */
export function copyBefore(client: Database, path: string, migrationsFolder: string) {
  if (path === ":memory:" || path === "") return;
  if (!client.query("SELECT 1 FROM sqlite_master WHERE name = '__drizzle_migrations'").get()) return;
  const done = new Set(
    (client.query("SELECT name FROM __drizzle_migrations").all() as { name: string }[]).map((m) => m.name),
  );
  const next = readdirSync(migrationsFolder)
    .filter((name) => /^\d{14}_/.test(name) && !done.has(name))
    .sort()[0];
  if (!next) return;
  const copy = `${path}.before-${next}`;
  if (existsSync(copy)) return;
  // Under another name until it is whole: a copy cut short must not pass for one.
  rmSync(`${copy}.part`, { force: true });
  client.query("VACUUM INTO ?").run(`${copy}.part`);
  renameSync(`${copy}.part`, copy);
}
