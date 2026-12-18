import { describe, expect, test } from "vite-plus/test";
import { syncPillState, syncedAt } from "./syncState.ts";

const now = new Date(2026, 11, 18, 14, 30);
const at = (h: number, m: number, day = 18) => new Date(2026, 11, day, h, m).getTime();
const review = () => {};
const base = { online: true, waiting: 0, failed: 0, lastSynced: at(8, 12), now };

describe("syncedAt", () => {
  test("today shows the time, earlier days the date", () => {
    expect(syncedAt(at(8, 5), now)).toBe("08:05");
    expect(syncedAt(at(23, 59, 17), now)).toBe("17 Dec");
    expect(syncedAt(undefined, now)).toBe("");
  });
});

describe("syncPillState", () => {
  test("online with nothing queued is synced at the last load", () => {
    expect(syncPillState(base, review)).toEqual({ kind: "synced", at: "08:12" });
  });

  test("online with queued writes is syncing them", () => {
    expect(syncPillState({ ...base, waiting: 2 }, review)).toEqual({ kind: "syncing", count: 2 });
  });

  test("offline counts the waiting writes and keeps the last sync time", () => {
    expect(syncPillState({ ...base, online: false, waiting: 1 }, review)).toEqual({
      kind: "offline",
      waiting: 1,
      at: "08:12",
    });
    expect(syncPillState({ ...base, online: false, lastSynced: undefined }, review)).toEqual({
      kind: "offline",
      waiting: 0,
    });
  });

  test("a refused write wins over everything, offline included", () => {
    const state = syncPillState({ ...base, online: false, waiting: 3, failed: 1 }, review);
    expect(state).toEqual({ kind: "failed", onRetry: review });
  });

  test("writes refused for want of a session ask to sign in again, unless offline", () => {
    const signIn = () => {};
    expect(syncPillState({ ...base, waiting: 1, signedOut: 2 }, review, signIn)).toEqual({
      kind: "signedOut",
      count: 2,
      onSignIn: signIn,
    });
    expect(syncPillState({ ...base, online: false, waiting: 1, signedOut: 2 }, review, signIn)).toEqual({
      kind: "offline",
      waiting: 3,
      at: "08:12",
    });
  });
});
