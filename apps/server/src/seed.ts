// Adds the fictional demo Trip "Korea → Japan" for a user (see demo.ts):
//   bun run --filter @travelog/server seed -- --user <userId> [--db path]

import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { parseArgs } from "node:util";
import { openDb } from "@travelog/domain/db";
import { loadConfig } from "./config.ts";
import { seedDemoTrip } from "./demo.ts";

const { values } = parseArgs({
  args: process.argv.slice(2),
  options: { user: { type: "string" }, db: { type: "string" } },
});
if (!values.user) {
  console.error("Usage: bun run --filter @travelog/server seed -- --user <userId> [--db path]");
  process.exit(1);
}
const config = loadConfig();
const dbPath = values.db ?? config.DATABASE_PATH;
mkdirSync(dirname(dbPath), { recursive: true });
const db = openDb(dbPath, config.MIGRATIONS_DIR);
const { tripId, startDate, endDate } = seedDemoTrip(db, values.user);
console.log(`Seeded "Korea → Japan" (${startDate} to ${endDate}, today is Day 21) as trip ${tripId}`);
