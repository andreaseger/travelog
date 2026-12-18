import type { MutationState } from "@tanstack/react-query";
import { beforeEach, describe, expect, test } from "vite-plus/test";
import { defineOfflineMutation, retryWrite, shouldPersistWrite, type Queued } from "./offline.ts";
import { queryClient } from "./queryClient.ts";

type Order = { date: string; ids: string[] };

const sent: string[] = [];
const order = defineOfflineMutation("test.order", {
  mutationFn: async ({ date, ids }: Order) => {
    sent.push(`${date}: ${ids.join(" ")}`);
  },
  describe: ({ date }) => `New order for ${date}`,
  replaces: (newer, older) => newer.date === older.date,
});

/** A write in the cache as the user left it: sent, or failed with a server error. */
function write(input: Order, status: "success" | "error", submittedAt: number) {
  const variables: Queued<Order> = { input, idempotencyKey: crypto.randomUUID() };
  const state: MutationState = {
    context: undefined,
    data: undefined,
    error: status === "error" ? Object.assign(new Error("500"), { status: 500 }) : null,
    failureCount: status === "error" ? 3 : 0,
    failureReason: null,
    isPaused: false,
    status,
    variables,
    submittedAt,
  };
  return queryClient.getMutationCache().build(queryClient, { mutationKey: order.mutationKey }, state);
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  queryClient.getMutationCache().clear();
  sent.length = 0;
});

describe("retrying a write that a later one replaced", () => {
  test("an older order for a day with a newer one that went through is dropped, not sent", async () => {
    const older = write({ date: "2026-12-18", ids: ["a", "b"] }, "error", 1);
    const newer = write({ date: "2026-12-18", ids: ["b", "a"] }, "success", 2);
    // Kept in the offline copy while the older one is still failed, so a reload still knows.
    expect(shouldPersistWrite(newer)).toBe(true);

    expect(retryWrite(older.mutationId)).toEqual({ dropped: "New order for 2026-12-18" });
    await settle();
    expect(sent).toEqual([]);
    expect(queryClient.getMutationCache().getAll()).not.toContain(older);
    expect(shouldPersistWrite(newer)).toBe(false);
  });

  test("an order for another day, or an earlier one, doesn't stop the retry", async () => {
    const failed = write({ date: "2026-12-18", ids: ["a", "b"] }, "error", 2);
    const otherDay = write({ date: "2026-12-19", ids: ["c"] }, "success", 3);
    write({ date: "2026-12-18", ids: ["b", "a"] }, "success", 1);
    expect(shouldPersistWrite(otherDay)).toBe(false);

    expect(retryWrite(failed.mutationId)).toBeUndefined();
    await settle();
    expect(sent).toEqual(["2026-12-18: a b"]);
  });
});
