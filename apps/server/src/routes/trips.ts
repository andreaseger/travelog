import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../app.ts";
import { SuggestionAnswer, TripCreate, TripPatch } from "../services/inputs.ts";
import { updateTrip } from "../services/route.ts";
import { createTrip, deleteTrip, listChanges, listTripsWithStops, tripOverview } from "../services/trips.ts";
import { tripTotals } from "../services/money.ts";
import { answerSuggestion } from "../services/settings.ts";
import { ctxOf } from "./middleware.ts";

export const tripRoutes = new Hono<AppEnv>()
  .get("/", (c) => c.json(listTripsWithStops(ctxOf(c))))
  .post("/", zValidator("json", TripCreate), (c) => c.json(createTrip(ctxOf(c), c.req.valid("json")), 201))
  .get("/:tripId", async (c) => {
    const overview = tripOverview(ctxOf(c), c.var.tripId, c.var.role);
    const totals = await tripTotals(ctxOf(c), c.var.integrations.rates, c.var.tripId);
    return c.json({ ...overview, totals });
  })
  .patch("/:tripId", zValidator("json", TripPatch), (c) =>
    c.json(updateTrip(ctxOf(c), c.var.tripId, c.req.valid("json"))),
  )
  .delete("/:tripId", (c) => {
    deleteTrip(ctxOf(c), c.var.tripId, c.var.role);
    return c.body(null, 204);
  })
  .post("/:tripId/suggestion", zValidator("json", SuggestionAnswer), (c) => {
    answerSuggestion(ctxOf(c), c.var.tripId, c.req.valid("json"));
    return c.body(null, 204);
  })
  .get(
    "/:tripId/changes",
    zValidator("query", z.object({ limit: z.coerce.number().int().min(1).max(500).default(100) })),
    (c) => c.json(listChanges(ctxOf(c), c.var.tripId, c.req.valid("query").limit)),
  );
