// Adds the fictional demo Trip "Korea → Japan" for a user (see demo.ts):
//   bun apps/server/src/seed.ts --user <email or user id> [--db path]
// With an email, sign in once first so the user exists.

import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { parseArgs } from "node:util";
import { openDb } from "@travelog/domain/db";
import { user } from "@travelog/domain/schema";
import { eq } from "drizzle-orm";
import { loadConfig } from "./config.ts";
import { seedDemoTrip } from "./demo.ts";

const { values } = parseArgs({
  args: process.argv.slice(2),
  options: { user: { type: "string" }, db: { type: "string" } },
});
if (!values.user) {
  console.error("Usage: bun apps/server/src/seed.ts --user <email or user id> [--db path]");
  process.exit(1);
}
const config = loadConfig();
const dbPath = values.db ?? config.DATABASE_PATH;
mkdirSync(dirname(dbPath), { recursive: true });
const db = openDb(dbPath, config.MIGRATIONS_DIR);
let userId = values.user;
if (userId.includes("@")) {
  const found = db.select({ id: user.id }).from(user).where(eq(user.email, userId.toLowerCase())).get();
  if (!found) {
    console.error(`No user with email ${userId} yet: sign in once, then run this again.`);
    process.exit(1);
  }
  userId = found.id;
}
const { tripId, startDate, endDate } = seedDemoTrip(db, userId);
console.log(`Seeded "Korea → Japan" (${startDate} to ${endDate}, today is Day 21) as trip ${tripId}`);
