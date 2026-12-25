import { Database } from "bun:sqlite";
import { cpSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, expect, test } from "bun:test";
import { MIGRATIONS_FOLDER, openDb } from "../src/db.ts";

const dir = mkdtempSync(join(tmpdir(), "travelog-titles-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

test("a title nobody gave names the Segments' modes, every other one stays", () => {
  const path = join(dir, "old.sqlite");
  const old = join(dir, "drizzle");
  for (const name of readdirSync(MIGRATIONS_FOLDER).filter((n) => n < "20261225132144"))
    cpSync(join(MIGRATIONS_FOLDER, name), join(old, name), { recursive: true });
  (openDb(path, old).$client as Database).close();
  const db = new Database(path);
  const segment = (id: string, option: string, position: number, mode: string) =>
    `('${id}', '${option}', ${position}, '${mode}', 'A', 'B', '2027-04-08', '18:00', 'Asia/Tokyo', '2027-04-08', '20:00', 'Asia/Tokyo')`;
  db.exec(`INSERT INTO trip (id, name, start_date, end_date, ics_token) VALUES ('t', 'Old', '2027-04-01', '2027-04-20', 'ics');
    INSERT INTO leg (id, trip_id) VALUES ('l', 't');
    INSERT INTO leg_option (id, leg_id, title, title_custom, mode) VALUES
      ('mixed', 'l', 'Train', false, 'train'), ('named', 'l', 'G1234', true, 'train'), ('bare', 'l', 'Ferry', false, 'ferry');
    INSERT INTO segment (id, leg_option_id, position, mode, from_name, to_name, depart_date, depart_time, depart_tz, arrive_date, arrive_time, arrive_tz)
      VALUES ${segment("c", "mixed", 2, "train")}, ${segment("a", "mixed", 1, "bus")}, ${segment("b", "mixed", 0, "train")}, ${segment("d", "named", 0, "bus")};`);
  db.close();

  (openDb(path).$client as Database).close();
  const now = new Database(path);
  expect(now.query("SELECT id, title FROM leg_option ORDER BY id").all()).toEqual([
    { id: "bare", title: "Ferry" },
    { id: "mixed", title: "Train + Bus" },
    { id: "named", title: "G1234" },
  ]);
  now.close();
});
