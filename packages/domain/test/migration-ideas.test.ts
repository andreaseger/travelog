import { Database } from "bun:sqlite";
import { cpSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, test } from "bun:test";
import { MIGRATIONS_FOLDER, openDb } from "../src/db.ts";

// The migration to Ideas on the map runs unattended on a database with real Trips. It rebuilds the
// `idea` table while foreign keys are on, so this starts from a database made with the old schema.

// Later migrations change these tables again, so it ends right after its own.
const dir = mkdtempSync(join(tmpdir(), "travelog-migration-"));
const path = join(dir, "old.sqlite");
afterAll(() => rmSync(dir, { recursive: true, force: true }));

type Row = Record<string, string | number | bigint | null>;
const all = (sql: string) => {
  const db = new Database(path, { readonly: true });
  const rows = db.query(sql).all() as Row[];
  db.close();
  return rows;
};
const without = (rows: Row[], ...columns: string[]) =>
  rows.map((row) => Object.fromEntries(Object.entries(row).filter(([column]) => !columns.includes(column))));
/** The migrations up to a date, in a folder of their own. */
const until = (stamp: string) => {
  const folder = join(dir, stamp);
  for (const name of readdirSync(MIGRATIONS_FOLDER).filter((n) => n < stamp))
    cpSync(join(MIGRATIONS_FOLDER, name), join(folder, name), { recursive: true });
  return folder;
};
const AFTER = "20261222220252";
let before: { ideas: Row[]; entries: Row[] };

beforeAll(() => {
  const old = until("20261222220000");
  // The rows are typed for today's schema, so the old ones go in as SQL.
  (openDb(path, old).$client as Database).close();
  const db = new Database(path);
  db.exec(`PRAGMA foreign_keys = ON;
    INSERT INTO trip (id, name, start_date, end_date, ics_token) VALUES ('t', 'Old', '2027-04-01', '2027-04-20', 'ics');
    INSERT INTO destination (id, trip_id, name, time_zone, lat, lng, base_destination_id, notes) VALUES
      ('osaka', 't', 'Osaka', 'Asia/Tokyo', 34.69, 135.50, NULL, 'Tickets'),
      ('kyoto', 't', 'Kyoto', 'Asia/Tokyo', 35.01, 135.77, NULL, ''),
      ('nara', 't', 'Nara', 'Asia/Tokyo', 34.685, 135.805, 'osaka', ''),
      ('hiroshima', 't', 'Hiroshima', 'Asia/Tokyo', 34.39, 132.455, 'osaka', ''),
      ('kobe', 't', 'Kobe', 'Asia/Tokyo', 34.69, 135.195, 'osaka', 'Beef here'),
      ('himeji', 't', 'Himeji', 'Asia/Tokyo', 34.83, 134.69, 'osaka', ''),
      ('uji', 't', 'Uji', 'Asia/Tokyo', 34.88, 135.80, 'kyoto', ''),
      ('okayama', 't', 'Okayama', 'Asia/Tokyo', 34.66, 133.93, NULL, ''),
      ('empty', 't', 'Koyasan', 'Asia/Tokyo', 34.21, 135.59, 'osaka', '');
    INSERT INTO stop (id, trip_id, destination_id, position, arrive_date, depart_date) VALUES
      ('s1', 't', 'osaka', 0, '2027-04-02', '2027-04-08'), ('s2', 't', 'kyoto', 1, '2027-04-08', '2027-04-12');
    INSERT INTO leg (id, trip_id, from_stop_id, to_stop_id) VALUES ('l', 't', 's1', 's2');
    INSERT INTO leg_option (id, leg_id, title) VALUES ('o', 'l', 'Train');
    INSERT INTO segment (id, leg_option_id, mode, from_name, to_name, depart_date, depart_time, depart_tz, arrive_date, arrive_time, arrive_tz, stopover_destination_id)
      VALUES ('g', 'o', 'train', 'A', 'B', '2027-04-08', '09:00', 'Asia/Tokyo', '2027-04-08', '10:00', 'Asia/Tokyo', 'okayama');
    INSERT INTO idea (id, destination_id, name, lat, lng, notes, links) VALUES
      ('castle', 'osaka', 'Castle', 34.687, 135.526, 'Go early', '["https://example.com"]'),
      ('snack', 'osaka', 'Try takoyaki', NULL, NULL, '', '[]'),
      ('farAway', 'osaka', 'Matsuyama', 33.84, 132.77, '', '[]'),
      ('temple', 'kyoto', 'Temple', 34.99, 135.78, '', '[]'),
      ('deer', 'nara', 'Deer', 34.685, 135.843, '', '[]'),
      ('dome', 'hiroshima', 'Dome', 34.395, 132.453, '', '[]'),
      ('harbour', 'kobe', 'Harbour', 34.68, 135.19, '', '[]'),
      ('white', 'himeji', 'White castle', 34.839, 134.694, '', '[]'),
      ('noodles', 'himeji', 'Noodles somewhere', NULL, NULL, '', '[]'),
      ('tea', 'uji', 'Tea', 34.89, 135.80, '', '[]'),
      ('garden', 'okayama', 'Garden', 34.667, 133.936, '', '[]');
    INSERT INTO todo (id, trip_id, title, link_type, link_id) VALUES ('td', 't', 'Book tea', 'destination', 'uji');
    INSERT INTO day_trip (id, trip_id, date, destination_id) VALUES
      ('dt1', 't', '2027-04-05', 'kyoto'), ('dt2', 't', '2027-04-06', 'okayama');
    INSERT INTO plan_entry (id, trip_id, date, position, after_block, kind, idea_id, note, anchor_time, status, price, currency) VALUES
      ('v1', 't', '2027-04-03', 0, 'checkOut', 'visit', 'castle', NULL, '10:00', 'done', 600, 'JPY'),
      ('v2', 't', '2027-04-04', 0, NULL, 'visit', 'deer', NULL, NULL, 'planned', NULL, NULL),
      ('v3', 't', '2027-04-04', 1, NULL, 'visit', 'dome', NULL, NULL, 'planned', NULL, NULL),
      ('v4', 't', '2027-04-05', 0, NULL, 'visit', 'temple', NULL, NULL, 'skipped', NULL, NULL),
      ('v5', 't', '2027-04-08', 0, NULL, 'visit', 'garden', NULL, NULL, 'planned', NULL, NULL),
      ('v6', 't', '2027-04-09', 0, NULL, 'visit', 'temple', NULL, NULL, 'planned', NULL, NULL),
      ('n1', 't', '2027-04-06', 0, NULL, 'note', NULL, 'Laundry', NULL, 'planned', NULL, NULL);`);
  db.close();
  before = {
    ideas: all("SELECT * FROM idea ORDER BY id"),
    entries: all("SELECT * FROM plan_entry ORDER BY id"),
  };
  (openDb(path, until(AFTER)).$client as Database).close();
});

test("every Idea is kept with all its fields and gets its Trip", () => {
  const after = all("SELECT * FROM idea ORDER BY id");
  expect(without(after, "trip_id", "destination_id", "local_name_hidden")).toEqual(
    without(before.ideas, "destination_id"),
  );
  expect(new Set(after.map((i) => i.trip_id))).toEqual(new Set(["t"]));
});

test("every Visit and note survives the rebuild of the table they refer to", () => {
  const after = all("SELECT * FROM plan_entry ORDER BY id").filter((e) =>
    before.entries.some((b) => b.id === e.id),
  );
  expect(without(after, "day_trip_from_id")).toEqual(before.entries);
  expect(all("PRAGMA foreign_key_check")).toEqual([]);
});

test("an Idea keeps its Destination as a pin only where its spot on the map doesn't say enough", () => {
  const pins = Object.fromEntries(
    all("SELECT id, destination_id FROM idea").map((i) => [i.id, i.destination_id]),
  );
  expect(pins).toEqual({
    castle: null,
    temple: null,
    deer: null,
    dome: null,
    harbour: null,
    white: null,
    tea: null,
    garden: null,
    // No location, or far beyond the reach.
    snack: "osaka",
    noodles: "himeji",
    farAway: "osaka",
  });
});

test("Day Trip containers go, unless they hold something of their own", () => {
  const names = all("SELECT name FROM destination ORDER BY name").map((d) => d.name);
  // Kobe has notes, Himeji an Idea without a location, Uji a To-do, Okayama is a Stopover, Koyasan has no Ideas.
  expect(names).toEqual(["Himeji", "Kobe", "Koyasan", "Kyoto", "Okayama", "Osaka", "Uji"]);
});

test("Visits a Day Trip accepted stay accepted, from the Stop of that day", () => {
  const from = Object.fromEntries(
    all("SELECT id, day_trip_from_id FROM plan_entry").map((e) => [e.id, e.day_trip_from_id]),
  );
  expect(from).toMatchObject({
    v1: null,
    v2: "osaka",
    v3: "osaka",
    v4: "osaka",
    v5: null,
    v6: null,
    n1: null,
  });
  // The Day Trip to Okayama had no Visit yet: the day says so in a note.
  expect(all("SELECT date, position, note FROM plan_entry WHERE kind = 'note' ORDER BY position")).toEqual([
    { date: "2027-04-06", position: 0, note: "Laundry" },
    { date: "2027-04-06", position: 1, note: "Day trip to Okayama" },
  ]);
});

test("the leftovers are gone and the constraints are in place", () => {
  const tables = all("SELECT name FROM sqlite_master WHERE type = 'table'").map((t) => t.name);
  expect(tables.filter((t) => String(t).startsWith("__") && t !== "__drizzle_migrations")).toEqual([]);
  expect(tables).not.toContain("day_trip");
  const db = openDb(path, until(AFTER)).$client as Database;
  // Deleting a Destination lets go of its Ideas; deleting an Idea takes its Visits.
  db.exec("DELETE FROM destination WHERE id = 'himeji'; DELETE FROM idea WHERE id = 'castle';");
  expect(db.query("SELECT destination_id FROM idea WHERE id = 'noodles'").get()).toEqual({
    destination_id: null,
  });
  expect(db.query("SELECT 1 FROM plan_entry WHERE id = 'v1'").all()).toEqual([]);
  db.close();
});
