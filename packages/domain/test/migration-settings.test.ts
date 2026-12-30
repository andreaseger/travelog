import { Database } from "bun:sqlite";
import { cpSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, test } from "bun:test";
import { MIGRATIONS_FOLDER, openDb } from "../src/db.ts";

// The migration to settings that inherit runs unattended on a database with real Trips, and changes
// the two tables everything else hangs on. It starts from a database made with the old schema.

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
const TABLES = ["trip", "trip_member", "destination", "stop", "stay", "leg", "leg_option", "segment"].concat([
  "idea",
  "day_plan",
  "plan_entry",
  "todo",
  "change",
  "user",
  "passkey",
]);
const snapshot = () => Object.fromEntries(TABLES.map((t) => [t, all(`SELECT * FROM "${t}" ORDER BY 1, 2`)]));
let before: Record<string, Row[]>;

beforeAll(() => {
  const old = join(dir, "drizzle");
  // The travel mode's changes a table that one makes; the shared Ideas' takes the Ideas apart,
  // and the pictures' needs what that one makes.
  const later = /_(settings_that_inherit|travel_mode|shared_ideas|pictures)$/;
  for (const name of readdirSync(MIGRATIONS_FOLDER).filter((n) => !later.test(n)))
    cpSync(join(MIGRATIONS_FOLDER, name), join(old, name), { recursive: true });
  (openDb(path, old).$client as Database).close();
  const db = new Database(path);
  db.exec(`PRAGMA foreign_keys = ON;
    INSERT INTO user (id, name, email) VALUES ('u', 'Ana', 'ana@example.com');
    INSERT INTO passkey (id, name, public_key, user_id, credential_id, counter, device_type, backed_up)
      VALUES ('pk', 'Laptop', 'key', 'u', 'cred', 0, 'multiDevice', 1);
    INSERT INTO trip (id, name, start_date, end_date, home_name, home_time_zone, day_start, currency, share_token, ics_token) VALUES
      ('asia', 'Asia', '2027-04-01', '2027-04-20', 'Graz', 'Europe/Vienna', '08:30', 'JPY', 'share', 'i1'),
      ('alps', 'Alps', '2025-07-01', '2025-07-09', 'Vienna', 'Europe/Vienna', '09:00', 'EUR', NULL, 'i2'),
      ('ideas', 'Only Ideas', '2027-09-01', '2027-09-09', 'Home', 'Europe/Vienna', '09:00', 'EUR', NULL, 'i3'),
      ('odd', 'Odd', '2027-10-01', '2027-10-09', 'Home', 'Europe/Vienna', '09:00', 'EUR', NULL, 'i4');
    INSERT INTO trip_member (trip_id, user_id, role) VALUES ('asia', 'u', 'owner'), ('alps', 'u', 'owner');
    INSERT INTO destination (id, trip_id, name, local_name, lang, country_code, time_zone, reach_km, notes) VALUES
      ('osaka', 'asia', 'Osaka', '大阪', 'ja', 'JP', 'Asia/Tokyo', 130, 'Tickets'),
      ('seoul', 'asia', 'Seoul', '서울', NULL, 'KR', 'Asia/Seoul', 60, ''),
      ('tokyo', 'asia', 'Tokyo', '東京', 'ja', 'JP', 'Asia/Tokyo', 0, ''),
      ('tyrol', 'alps', 'Innsbruck', NULL, NULL, 'AT', 'Europe/Vienna', 130, ''),
      ('fes', 'odd', 'Somewhere', 'ⴼⴰⵙ', NULL, 'MA', 'Africa/Casablanca', 130, '');
    INSERT INTO stop (id, trip_id, destination_id, position, arrive_date, depart_date) VALUES
      ('s1', 'asia', 'seoul', 0, '2027-04-02', '2027-04-08'), ('s2', 'asia', 'osaka', 1, '2027-04-08', '2027-04-12');
    INSERT INTO stay (id, stop_id, name, check_in_date, check_out_date, price, currency) VALUES
      ('st1', 's1', 'Garden', '2027-04-02', '2027-04-08', 1000, NULL),
      ('st2', 's2', 'River', '2027-04-08', '2027-04-12', 2000, 'USD'),
      ('st3', 's2', 'Unpriced', '2027-04-08', '2027-04-12', NULL, NULL);
    INSERT INTO leg (id, trip_id, from_stop_id, to_stop_id) VALUES ('l', 'asia', 's1', 's2');
    INSERT INTO leg_option (id, leg_id, title, price) VALUES ('o', 'l', 'Ferry', 3000);
    INSERT INTO segment (id, leg_option_id, mode, from_name, to_name, depart_date, depart_time, depart_tz, arrive_date, arrive_time, arrive_tz)
      VALUES ('g', 'o', 'ferry', 'A', 'B', '2027-04-08', '09:00', 'Asia/Seoul', '2027-04-08', '15:00', 'Asia/Tokyo');
    INSERT INTO idea (id, trip_id, destination_id, name, local_name) VALUES
      ('castle', 'asia', 'osaka', 'Castle', '大阪城'), ('hut', 'alps', NULL, 'Hut', NULL),
      ('market', 'ideas', NULL, 'Market', 'ตลาด'), ('wall', 'ideas', NULL, 'Wall', '长城');
    INSERT INTO day_plan (id, trip_id, date, start_time) VALUES ('dp', 'asia', '2027-04-09', '07:00');
    INSERT INTO plan_entry (id, trip_id, date, position, idea_id, price, day_trip_from_id) VALUES
      ('v', 'asia', '2027-04-09', 0, 'castle', 600, 'osaka');
    INSERT INTO todo (id, trip_id, title) VALUES ('td', 'asia', 'Book');
    INSERT INTO change (id, trip_id, entity, entity_id, action, actor_type) VALUES ('c', 'asia', 'trip', 'asia', 'create', 'user');`);
  db.close();
  before = snapshot();
  const now = join(dir, "now");
  for (const name of readdirSync(MIGRATIONS_FOLDER).filter((n) => !/_(shared_ideas|pictures)$/.test(n)))
    cpSync(join(MIGRATIONS_FOLDER, name), join(now, name), { recursive: true });
  (openDb(path, now).$client as Database).close();
});

/** The columns the migration fills or changes; everything else must be exactly as it was. */
const TOUCHED = new Set(
  ["reach_km", "day_start", "currency", "totals_currency", "local_names", "dismissed_countries"].concat([
    "local_name_hidden",
    "last_used_at",
    "lang",
    "travel_mode",
  ]),
);

test("no row is lost, and nothing else in them changes", () => {
  const rest = (tables: Record<string, Row[]>) =>
    Object.fromEntries(
      Object.entries(tables).map(([table, rows]) => [
        table,
        rows.map((row) => Object.fromEntries(Object.entries(row).filter(([column]) => !TOUCHED.has(column)))),
      ]),
    );
  expect(rest(snapshot())).toEqual(rest(before));
  expect(all("PRAGMA foreign_key_check")).toEqual([]);
  expect(all("SELECT name FROM sqlite_master WHERE name = '__local'")).toEqual([]);
});

test("what equals the default is inherited, everything else is kept; Home always is", () => {
  expect(
    all("SELECT id, home_name, day_start, currency, totals_currency, reach_km FROM trip ORDER BY id"),
  ).toEqual([
    row("alps", "Vienna"),
    { ...row("asia", "Graz"), day_start: "08:30", currency: "JPY" },
    row("ideas", "Home"),
    row("odd", "Home"),
  ]);
  expect(
    Object.fromEntries(all("SELECT id, reach_km FROM destination").map((d) => [d.id, d.reach_km])),
  ).toEqual({ osaka: null, seoul: 60, tokyo: 0, tyrol: null, fes: null });
});
const row = (id: string, home_name: string): Row => ({
  id,
  home_name,
  day_start: null,
  currency: null,
  totals_currency: null,
  reach_km: null,
});

test("a price without a currency keeps the one it was counted in", () => {
  expect(all("SELECT id, currency FROM stay ORDER BY id").map((s) => s.currency)).toEqual([
    "JPY",
    "USD",
    null,
  ]);
  expect(all("SELECT currency FROM leg_option UNION ALL SELECT currency FROM plan_entry")).toEqual([
    { currency: "JPY" },
    { currency: "JPY" },
  ]);
});

test("local names that were shown stay switched on", () => {
  const shown = Object.fromEntries(
    all("SELECT id, local_names FROM trip").map((t) => [
      t.id,
      t.local_names && JSON.parse(`${t.local_names}`),
    ]),
  );
  expect(shown).toEqual({ asia: ["ja", "ko"], alps: null, ideas: ["th", "zh-Hans"], odd: ["und"] });
});
