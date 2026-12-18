import { expect, test } from "bun:test";
import { fakePlaces } from "../src/integrations/fakes.ts";
import { makeApp } from "./helpers.ts";

test("GET /api/health answers ok", async () => {
  const { app } = makeApp();
  const res = await app.request("/api/health");
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ ok: true });
});

test("GET /api/config exposes the browser Maps key, whether place search is on, and the MCP URL", async () => {
  const withKey = makeApp({ GOOGLE_MAPS_API_KEY: "browser-key" }, {}, { places: fakePlaces([]) });
  expect(await (await withKey.app.request("/api/config")).json()).toEqual({
    googleMapsApiKey: "browser-key",
    placesEnabled: true,
    mcpUrl: "http://localhost:3000/mcp",
  });
  const without = makeApp({ BASE_URL: "http://travelog.lan:3000" });
  expect(await (await without.app.request("/api/config")).json()).toEqual({
    googleMapsApiKey: null,
    placesEnabled: false,
    mcpUrl: null,
  });
});
