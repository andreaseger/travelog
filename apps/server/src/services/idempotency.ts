import { schema } from "@travelog/domain/db";
import { eq } from "drizzle-orm";
import type { Q } from "./core.ts";

// Idempotent writes: a client-supplied key runs a write once; a repeat gets the stored result. The
// REST middleware (Idempotency-Key header) and the MCP write tools (idempotencyKey argument) share it.

export function findIdempotent(q: Q, key: string) {
  return q.select().from(schema.idempotencyKey).where(eq(schema.idempotencyKey.key, key)).get();
}

export function storeIdempotent(
  q: Q,
  row: { key: string; principal: string; status: number; body: unknown },
) {
  q.insert(schema.idempotencyKey).values(row).onConflictDoNothing().run();
}
