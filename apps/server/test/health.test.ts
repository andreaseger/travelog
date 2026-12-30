import { expect, test } from "bun:test";
import { fakePlaces } from "../src/integrations/fakes.ts";
import { makeApp } from "./helpers.ts";

test("GET /api/health answers ok with the running version", async () => {
  const { app } = makeApp({ TRAVELOG_VERSION: "2026.12.3", TRAVELOG_REVISION: "dae9ec1" });
  const res = await app.request("/api/health");
  expect(res.status).toBe(200);
  expect(await res.json()).toMatchObject({ ok: true, version: "2026.12.3", revision: "dae9ec1" });
});

test("GET /api/config exposes the browser Maps key, whether place search is on, and the MCP URL", async () => {
  const withKey = makeApp({ GOOGLE_MAPS_API_KEY: "browser-key" }, {}, { places: fakePlaces([]) });
  expect(await (await withKey.app.request("/api/config")).json()).toEqual({
    openMap: true,
    devLogin: null,
    googleMapsApiKey: "browser-key",
    picturesEnabled: false,
    placesEnabled: true,
    suggestionsEnabled: false,
    googlePlaces: false,
    mcpUrl: "http://localhost:3000/mcp",
  });
  // An empty key (as the e2e server sets it) counts as no key.
  const without = makeApp({ BASE_URL: "http://travelog.lan:3000", GOOGLE_MAPS_API_KEY: "" });
  expect(await (await without.app.request("/api/config")).json()).toEqual({
    openMap: true,
    devLogin: null,
    googleMapsApiKey: null,
    picturesEnabled: false,
    placesEnabled: false,
    suggestionsEnabled: false,
    googlePlaces: false,
    mcpUrl: null,
  });
});

test("no other site can show the app in a frame", async () => {
  const { app } = makeApp();
  for (const path of ["/api/health", "/api/trips", "/not-there"]) {
    const { headers } = await app.request(path);
    expect(headers.get("content-security-policy")).toBe("frame-ancestors 'none'");
    expect(headers.get("x-content-type-options")).toBe("nosniff");
    expect(headers.get("referrer-policy")).toBe("strict-origin-when-cross-origin");
  }
});
