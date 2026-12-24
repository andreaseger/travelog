import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { compress } from "hono/compress";
import { z } from "zod";
import type { AppEnv } from "../app.ts";
import { timeZoneAt } from "../integrations/timezone.ts";
import type { LatLng } from "../integrations/types.ts";
import { cityFromPlace, loadCities, searchCities } from "../services/cities.ts";
import { placeRefsNear } from "../services/ideas.ts";
import { IdeaFromPlace } from "../services/inputs.ts";
import { checkRef, createIdeaFromPlace, requirePlaces, staySuggestions } from "../services/places.ts";
import { knownPlaces } from "../services/place-cache.ts";
import { withCity } from "../services/nearness.ts";
import { suggestions } from "../services/suggestions.ts";
import { transitLines } from "../services/transit-cache.ts";
import { ctxOf } from "./middleware.ts";

/** "lat,lng" → coordinates. */
const Near = z
  .string()
  .regex(/^-?\d+(\.\d+)?,-?\d+(\.\d+)?$/, "Expected near=lat,lng")
  .transform((s): LatLng => {
    const [lat, lng] = s.split(",").map(Number) as [number, number];
    return { lat, lng };
  })
  .refine((p) => Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180, "Coordinates out of range")
  .optional();

/**
 * Place search and details (mounted at /places, signed-in users only). Details are kept on the
 * server after the first lookup (ADR 0005), so showing a place again asks nobody.
 * City suggestions come from the bundled GeoNames list, and may be stored.
 */
export const placeRoutes = new Hono<AppEnv>()
  /**
   * Cities whose English or local name starts with `q`, biggest first. With an Autocomplete
   * `session` and a place provider, Google's suggestions follow when the list has no good match.
   */
  .get(
    "/cities",
    zValidator(
      "query",
      z.object({ q: z.string().trim().min(1).max(100), session: z.string().min(1).max(200).optional() }),
    ),
    async (c) => {
      const { q, session } = c.req.valid("query");
      const index = loadCities(c.var.config.CITIES_PATH);
      return c.json(await searchCities(index, c.var.integrations.places, q, session));
    },
  )
  /**
   * The city a spot on the map goes by, or null far from all of them, and the spot's time zone: what
   * making an area of Ideas a Stop needs to know about it.
   */
  .get("/cities/near", zValidator("query", z.object({ at: Near.unwrap() })), (c) => {
    const { lat, lng } = c.req.valid("query").at;
    const city = loadCities(c.var.config.CITIES_PATH).near(lat, lng);
    return c.json({ city, timeZone: timeZoneAt(lat, lng) });
  })
  /** A city from one of Google's suggestions: one lookup, which ends the Autocomplete session. */
  .get(
    "/cities/:ref",
    zValidator(
      "query",
      z.object({
        /** The suggestion's name, which the city keeps (the user's own, ADR 0002). */
        name: z.string().trim().min(1).max(200),
        /** The suggestion's guessed country: the local name is asked in its language. */
        country: z.string().length(2).optional(),
        session: z.string().max(200).optional(),
      }),
    ),
    async (c) => {
      const places = requirePlaces(c.var.integrations.places);
      const ref = c.req.param("ref");
      checkRef(places, ref);
      const { name, country, session } = c.req.valid("query");
      const index = loadCities(c.var.config.CITIES_PATH);
      return c.json(await cityFromPlace(index, places, ref, { name, countryCode: country, session }));
    },
  )
  .get(
    "/search",
    zValidator("query", z.object({ q: z.string().trim().min(1).max(200), near: Near })),
    async (c) => {
      const { q, near } = c.req.valid("query");
      return c.json({ results: await requirePlaces(c.var.integrations.places).search(q, near) });
    },
  )
  .get(
    "/autocomplete",
    zValidator(
      "query",
      z.object({
        input: z.string().trim().min(1).max(200),
        /** A client-made token (a UUID) shared by the keystrokes of one search and the pick. */
        session: z.string().min(1).max(200),
        near: Near,
        /** "google" asks Google only: the way past open data that didn't have the right place. */
        source: z.enum(["auto", "google"]).default("auto"),
      }),
    ),
    async (c) => {
      const { input, session, near, source } = c.req.valid("query");
      const places = requirePlaces(c.var.integrations.places);
      return c.json({ suggestions: await places.autocomplete(input, session, near, "any", source) });
    },
  )
  /** A place's details. The ref is in the query: a guide's has "/" in it, which proxies refuse in a path. */
  .get(
    "/details",
    zValidator(
      "query",
      z.object({
        ref: z.string().min(1).max(300),
        lang: z.string().max(35).optional(),
        session: z.string().max(200).optional(),
      }),
    ),
    async (c) => {
      const places = requirePlaces(c.var.integrations.places);
      const { ref, lang, session } = c.req.valid("query");
      checkRef(places, ref);
      return c.json(await places.details(ref, { language: lang, session }));
    },
  )
  /** The same for clients that still ask this way. */
  .get(
    "/:ref",
    zValidator(
      "query",
      z.object({ lang: z.string().max(35).optional(), session: z.string().max(200).optional() }),
    ),
    async (c) => {
      const places = requirePlaces(c.var.integrations.places);
      const ref = c.req.param("ref");
      checkRef(places, ref);
      const { lang, session } = c.req.valid("query");
      return c.json(await places.details(ref, { language: lang, session }));
    },
  );

/** Ideas from places, and place search for Stays (mounted at /trips/:tripId). */
export const placeIdeaRoutes = new Hono<AppEnv>()
  .post("/ideas/from-place", zValidator("json", IdeaFromPlace), async (c) =>
    c.json(
      withCity(await createIdeaFromPlace(ctxOf(c), c.var.integrations, c.var.tripId, c.req.valid("json"))),
      201,
    ),
  )
  /** What the server already knows about the places in and near the Destination, for offline use. */
  .get("/destinations/:id/places", (c) =>
    c.json({ places: knownPlaces(c.var.db, placeRefsNear(c.var.db, c.var.tripId, c.req.param("id"))) }),
  )
  /**
   * Subway, light rail, monorail and tram lines around the Destination, for the map. `lines` is null
   * (202) while the source is still being asked, which can take a minute: ask again.
   */
  .get("/destinations/:id/transit-lines", async (c) => {
    const lines = await transitLines(ctxOf(c), c.var.integrations.transit, c.var.tripId, c.req.param("id"));
    return c.json({ lines }, lines ? 200 : 202);
  })
  /**
   * Places the travel guide lists in the Destination, to make Ideas of with POST /ideas/from-place.
   * `found` is null (202) while the guide is still being asked: ask again. Without a page about the
   * Destination `found.others` has pages to choose from, for `page`.
   */
  .get(
    "/destinations/:id/suggestions",
    // Half a megabyte for a very big city, and a third of that compressed.
    compress(),
    zValidator("query", z.object({ page: z.string().trim().min(1).max(255).optional() })),
    async (c) => {
      const { page } = c.req.valid("query");
      const { guides } = c.var.integrations;
      const found = await suggestions(ctxOf(c), guides, c.var.tripId, c.req.param("id"), page);
      return c.json({ found }, found ? 200 : 202);
    },
  )
  /** Hotels and other lodging near the Destination, for a Stay's name. Shown, not stored. */
  .get(
    "/destinations/:id/stay-places",
    zValidator(
      "query",
      z.object({ input: z.string().trim().min(3).max(200), session: z.string().min(1).max(200) }),
    ),
    async (c) =>
      c.json({
        suggestions: await staySuggestions(
          ctxOf(c),
          c.var.integrations.places,
          c.var.tripId,
          c.req.param("id"),
          c.req.valid("query"),
        ),
      }),
  );
