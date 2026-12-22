import { Database } from "bun:sqlite";
import { cpSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, expect, test } from "bun:test";
import { MIGRATIONS_FOLDER, openDb } from "../src/db.ts";

const dir = mkdtempSync(join(tmpdir(), "travelog-stopovers-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

test("Legs, Leg Options and Segments are as they were, for the whole Leg, and a Leg can have a Stopover", () => {
  const path = join(dir, "old.sqlite");
  const old = join(dir, "drizzle");
  for (const name of readdirSync(MIGRATIONS_FOLDER).filter((n) => n < "20261222225959"))
    cpSync(join(MIGRATIONS_FOLDER, name), join(old, name), { recursive: true });
  (openDb(path, old).$client as Database).close();
  const db = new Database(path);
  db.exec(`PRAGMA foreign_keys = ON;
    INSERT INTO trip (id, name, start_date, end_date, ics_token) VALUES ('t', 'Old', '2027-04-01', '2027-04-20', 'ics');
    INSERT INTO destination (id, trip_id, name, time_zone, lat, lng) VALUES
      ('o', 't', 'Onomichi', 'Asia/Tokyo', 34.409, 133.205), ('k', 't', 'Kyoto', 'Asia/Tokyo', 35.01, 135.77);
    INSERT INTO stop (id, trip_id, destination_id, position, arrive_date, depart_date) VALUES
      ('s1', 't', 'o', 0, '2027-04-02', '2027-04-08'), ('s2', 't', 'k', 1, '2027-04-08', '2027-04-12');
    INSERT INTO leg (id, trip_id, from_stop_id, to_stop_id, selected_option_id, notes) VALUES
      ('l', 't', 's1', 's2', 'a', 'Sit on the right');
    INSERT INTO leg_option (id, leg_id, title, mode, booking_status, price, currency) VALUES
      ('a', 'l', 'Train', 'train', 'booked', 9000, 'JPY'), ('b', 'l', 'Bus', 'bus', 'idea', NULL, NULL);
    INSERT INTO segment (id, leg_option_id, mode, from_name, to_name, depart_date, depart_time, depart_tz, arrive_date, arrive_time, arrive_tz, booking_ref)
      VALUES ('g', 'a', 'train', 'A', 'B', '2027-04-08', '18:00', 'Asia/Tokyo', '2027-04-08', '20:00', 'Asia/Tokyo', 'REF');`);
  const tables = ["leg", "leg_option", "segment"];
  const before = tables.map((t) => db.query(`SELECT * FROM ${t} ORDER BY id`).all());
  db.close();

  (openDb(path).$client as Database).close();
  const now = new Database(path);
  const [legs, options, segments] = tables.map((t) => now.query(`SELECT * FROM ${t} ORDER BY id`).all());
  expect(legs).toEqual(before[0]!);
  expect(options).toEqual(
    before[1]!.map((o) => ({ ...(o as object), from_stopover_id: null, to_stopover_id: null })),
  );
  expect(segments).toEqual(before[2]!);
  expect(now.query("SELECT * FROM leg_stopover").all()).toEqual([]);
  expect(now.query("PRAGMA foreign_key_check").all()).toEqual([]);

  // Deleting a Leg takes its Stopovers along.
  now.exec(
    "PRAGMA foreign_keys = ON; INSERT INTO leg_stopover (id, leg_id, name) VALUES ('v', 'l', 'Hiroshima')",
  );
  now.exec("DELETE FROM leg WHERE id = 'l'");
  expect(now.query("SELECT * FROM leg_stopover").all()).toEqual([]);
  now.close();
});
