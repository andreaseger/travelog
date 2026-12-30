import { Database } from "bun:sqlite";
import { cpSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, test } from "bun:test";
import { MIGRATIONS_FOLDER, openDb } from "../src/db.ts";

// The migration to Ideas all Trips share (ADR 0010) runs unattended on a database with real Trips:
// nothing anybody wrote may get lost, and no Day Plan may change.

const MIGRATION = readdirSync(MIGRATIONS_FOLDER).find((n) => n.endsWith("_shared_ideas"))!;
const dir = mkdtempSync(join(tmpdir(), "travelog-migration-"));
const path = join(dir, "old.sqlite");
afterAll(() => rmSync(dir, { recursive: true, force: true }));

type Row = Record<string, string | number | null>;
const all = (sql: string, file = path) => {
  const db = new Database(file, { readonly: true });
  const rows = db.query(sql).all() as Row[];
  db.close();
  return rows;
};
const UNTOUCHED = ["trip", "destination", "plan_entry", "document", "todo", "change"];
const rowsOf = () => UNTOUCHED.map((t) => all(`SELECT * FROM "${t}" ORDER BY id`));
let before: Row[][];

beforeAll(() => {
  const old = join(dir, "drizzle");
  for (const name of readdirSync(MIGRATIONS_FOLDER).filter((n) => n < MIGRATION))
    cpSync(join(MIGRATIONS_FOLDER, name), join(old, name), { recursive: true });
  (openDb(path, old).$client as Database).close();
  const db = new Database(path);
  db.exec(`PRAGMA foreign_keys = ON;
    INSERT INTO trip (id, name, start_date, end_date, ics_token) VALUES
      ('a', 'First', '2025-04-01', '2025-04-20', 'i1'), ('b', 'Second', '2027-04-01', '2027-04-20', 'i2'),
      ('c', 'Third', '2028-04-01', '2028-04-20', 'i3');
    INSERT INTO destination (id, trip_id, name, time_zone) VALUES ('osaka', 'a', 'Osaka', 'Asia/Tokyo');
    INSERT INTO idea (id, trip_id, destination_id, name, local_name, category, priority, duration_min, place_ref, lat, lng, address, notes, links, created_at) VALUES
      ('castle-a', 'a', NULL, 'Castle', '城', 'photoSpot', 'must', 90, NULL, 34.6870, 135.5260, 'Park 1', 'Only the park', '["https://a.example"]', '2025-01-01'),
      ('castle-b', 'b', NULL, 'castle ', NULL, 'activity', 'maybe', 60, 'osm:N1', 34.6873, 135.5262, NULL, 'Book the tower', '["https://b.example","https://a.example"]', '2026-01-01'),
      ('castle-c', 'c', NULL, 'Castle', NULL, 'activity', 'want', 60, NULL, 34.6871, 135.5261, NULL, '', '[]', '2026-02-01'),
      ('ref-a', 'a', NULL, 'Tower', NULL, 'activity', 'want', 60, 'google:X', 35.0, 139.0, NULL, 'Same words', '[]', '2025-01-01'),
      ('ref-b', 'b', NULL, 'The Tower', NULL, 'activity', 'want', 60, 'google:X', 35.004, 139.0, NULL, 'Same words', '[]', '2026-01-01'),
      ('snack', 'a', 'osaka', 'Try takoyaki', NULL, 'food', 'want', 60, NULL, NULL, NULL, NULL, '', '[]', '2025-01-01'),
      ('snack-b', 'b', NULL, 'Try takoyaki', NULL, 'food', 'want', 60, NULL, NULL, NULL, NULL, '', '[]', '2026-01-01'),
      ('cafe-1', 'a', NULL, 'Corner Cafe', NULL, 'food', 'want', 60, NULL, 34.600, 135.500, NULL, 'North one', '[]', '2025-01-01'),
      ('cafe-2', 'a', NULL, 'Corner Cafe', NULL, 'food', 'want', 60, NULL, 34.603, 135.500, NULL, 'South one', '[]', '2025-01-01'),
      ('cafe-b', 'b', NULL, 'Corner Cafe', NULL, 'food', 'want', 60, NULL, 34.601, 135.500, NULL, '', '[]', '2026-01-01'),
      ('far', 'b', NULL, 'Garden', NULL, 'park', 'want', 60, NULL, 36.0, 136.0, NULL, '', '[]', '2026-01-01'),
      ('far-c', 'c', NULL, 'Garden', NULL, 'park', 'want', 60, NULL, 36.1, 136.0, NULL, '', '[]', '2026-01-01');
    INSERT INTO plan_entry (id, trip_id, date, position, kind, idea_id, status) VALUES
      ('v1', 'a', '2025-04-03', 0, 'visit', 'castle-a', 'done'), ('v2', 'b', '2027-04-03', 0, 'visit', 'castle-b', 'planned');
    INSERT INTO document (id, trip_id, owner_type, owner_id, paperless_id, title, mime, linked_by) VALUES
      ('d', 'b', 'idea', 'castle-b', 7, 'Ticket', 'application/pdf', 'u');
    INSERT INTO todo (id, trip_id, title, link_type, link_id) VALUES ('t', 'b', 'Book', 'idea', 'castle-b');
    INSERT INTO change (id, trip_id, entity, entity_id, action, actor_type) VALUES ('h', 'b', 'idea', 'castle-b', 'create', 'user');`);
  db.close();
  before = rowsOf();
  // Up to this migration: later ones add columns of their own.
  const now = join(dir, "now");
  for (const name of readdirSync(MIGRATIONS_FOLDER).filter((n) => n <= MIGRATION))
    cpSync(join(MIGRATIONS_FOLDER, name), join(now, name), { recursive: true });
  (openDb(path, now).$client as Database).close();
});

const ideas = () =>
  Object.fromEntries(
    all(`SELECT i.id, i.spot_id, i.priority, i.destination_id, i.own_notes, i.own_duration_min,
      coalesce(i.own_notes, s.notes) AS notes, coalesce(i.own_duration_min, s.duration_min) AS duration
      FROM idea i JOIN spot s ON s.id = i.spot_id`).map(({ id, ...rest }) => [id, rest]),
  );

test("Visits, Documents, To-dos and the history stay as they are", () => {
  expect(rowsOf()).toEqual(before);
  expect(all("PRAGMA foreign_key_check")).toEqual([]);
  expect(all("SELECT name FROM sqlite_master WHERE name LIKE '\\_\\_%' ESCAPE '\\'")).toEqual([
    { name: "__drizzle_migrations" },
  ]);
});

test("the same place on three Trips is one, and each Trip keeps its notes, duration and priority", () => {
  expect(ideas()).toMatchObject({
    "castle-a": { spot_id: "castle-b", priority: "must", notes: "Only the park", duration: 90 },
    "castle-b": { spot_id: "castle-b", priority: "maybe", notes: "Book the tower", duration: 60 },
    "castle-c": { spot_id: "castle-b", priority: "want", notes: "Only the park", own_notes: null },
  });
  const [spot] = all("SELECT * FROM spot WHERE id = 'castle-b'");
  // What the one with a place knows, with what only the others did.
  expect(spot).toMatchObject({ place_ref: "osm:N1", lat: 34.6873, local_name: "城", address: "Park 1" });
  expect(JSON.parse(spot!.links as string).sort()).toEqual(["https://a.example", "https://b.example"]);
});

test("the same reference is the same place whatever it is called", () => {
  expect(ideas()).toMatchObject({
    "ref-a": { spot_id: "ref-a", own_notes: null },
    "ref-b": { spot_id: "ref-a", own_notes: null, notes: "Same words" },
  });
});

test("what only looks alike stays apart: without a place, far away, or two on one Trip", () => {
  const rows = ideas();
  for (const id of ["snack", "snack-b", "cafe-1", "cafe-2", "cafe-b", "far", "far-c"])
    expect(rows[id]).toMatchObject({ spot_id: id });
  expect(rows.snack!.destination_id).toBe("osaka");
  expect(rows["cafe-2"]!.notes).toBe("South one");
});

test("the database from before is kept beside it, once", () => {
  const copy = `${path}.before-${MIGRATION}`;
  expect(all("SELECT count(*) AS n FROM idea WHERE name IS NOT NULL", copy)).toEqual([{ n: 12 }]);
  (openDb(path, join(dir, "now")).$client as Database).close();
  expect(readdirSync(dir).filter((f) => f.includes(".before-"))).toHaveLength(1);
});
