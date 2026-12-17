import { expect, test } from "bun:test";
import { makeApp } from "./helpers.ts";

test("GET /api/health answers ok", async () => {
  const { app } = makeApp();
  const res = await app.request("/api/health");
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ ok: true });
});
