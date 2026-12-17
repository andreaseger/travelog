import { expect, test } from "bun:test";
import { makeApp } from "./helpers.ts";

test("GET /api/health answers ok", async () => {
  const { app } = makeApp();
  const res = await app.request("/api/health");
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ ok: true });
});

test("GET /api/config exposes the browser Maps key or null", async () => {
  const withKey = makeApp({ GOOGLE_MAPS_API_KEY: "browser-key" });
  expect(await (await withKey.app.request("/api/config")).json()).toEqual({
    googleMapsApiKey: "browser-key",
  });
  const without = makeApp();
  expect(await (await without.app.request("/api/config")).json()).toEqual({ googleMapsApiKey: null });
});
