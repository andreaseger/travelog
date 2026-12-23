import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../app.ts";
import {
  DestinationCreate,
  DestinationPatch,
  LegCreate,
  LegOptionBooking,
  LegOptionCreate,
  LegOptionPatch,
  LegPatch,
  SegmentCreate,
  SegmentPatch,
  StayCreate,
  StayPatch,
  StopCreate,
  StopDates,
  StopOrder,
  StopPatch,
  StopResize,
  StopoverCreate,
  StopoverRemove,
} from "../services/inputs.ts";
import { withStayPlace } from "../services/places.ts";
import * as route from "../services/route.ts";
import * as stopovers from "../services/stopovers.ts";
import { ctxOf } from "./middleware.ts";

/** The Autocomplete session that picking a place ends; never stored. */
const PlaceSession = { session: z.string().max(200).optional() };

/** Destinations, Stops, Stays, Legs, Leg Options and Segments of one Trip (mounted at /trips/:tripId). */
export const routeRoutes = new Hono<AppEnv>()
  .get("/destinations/:id", (c) => c.json(route.readDestination(c.var.db, c.var.tripId, c.req.param("id"))))
  .post("/destinations", zValidator("json", DestinationCreate), (c) =>
    c.json(route.createDestination(ctxOf(c), c.var.tripId, c.req.valid("json")), 201),
  )
  .patch("/destinations/:id", zValidator("json", DestinationPatch), (c) =>
    c.json(route.updateDestination(ctxOf(c), c.var.tripId, c.req.param("id"), c.req.valid("json"))),
  )
  .delete("/destinations/:id", (c) => {
    route.deleteDestination(ctxOf(c), c.var.tripId, c.req.param("id"));
    return c.body(null, 204);
  })

  .get("/stops/:id", (c) => c.json(route.getStopDetail(ctxOf(c), c.var.tripId, c.req.param("id"))))
  .post("/stops", zValidator("json", StopCreate), (c) =>
    c.json(route.createStop(ctxOf(c), c.var.tripId, c.req.valid("json")), 201),
  )
  .put("/stops/order", zValidator("json", StopOrder), (c) =>
    c.json(route.reorderTripStops(ctxOf(c), c.var.tripId, c.req.valid("json").ids)),
  )
  .put("/stops/dates", zValidator("json", StopDates), (c) =>
    c.json(route.setTripStopDates(ctxOf(c), c.var.tripId, c.req.valid("json"))),
  )
  .patch("/stops/:id", zValidator("json", StopPatch), (c) =>
    c.json(route.updateStop(ctxOf(c), c.var.tripId, c.req.param("id"), c.req.valid("json"))),
  )
  .post("/stops/:id/resize", zValidator("json", StopResize), (c) =>
    c.json(route.resizeTripStop(ctxOf(c), c.var.tripId, c.req.param("id"), c.req.valid("json"))),
  )
  .delete("/stops/:id", (c) => {
    route.deleteStop(ctxOf(c), c.var.tripId, c.req.param("id"));
    return c.body(null, 204);
  })

  // A Stay with a new place ref gets that place's coordinates (see withStayPlace).
  .post("/stops/:id/stays", zValidator("json", StayCreate.extend(PlaceSession)), async (c) => {
    const input = await withStayPlace(c.var.integrations.places, c.req.valid("json"), null);
    return c.json(route.createStay(ctxOf(c), c.var.tripId, c.req.param("id"), input), 201);
  })
  .patch("/stays/:id", zValidator("json", StayPatch.extend(PlaceSession)), async (c) => {
    const ctx = ctxOf(c);
    const before = route.getStay(ctx.db, c.var.tripId, c.req.param("id"));
    const patch = await withStayPlace(c.var.integrations.places, c.req.valid("json"), before);
    return c.json(route.updateStay(ctx, c.var.tripId, c.req.param("id"), patch));
  })
  .delete("/stays/:id", (c) => {
    route.deleteStay(ctxOf(c), c.var.tripId, c.req.param("id"));
    return c.body(null, 204);
  })

  .get("/legs/:id", (c) => c.json(route.getLegDetail(ctxOf(c), c.var.tripId, c.req.param("id"))))
  .post("/legs", zValidator("json", LegCreate), (c) =>
    c.json(route.createLeg(ctxOf(c), c.var.tripId, c.req.valid("json")), 201),
  )
  .patch("/legs/:id", zValidator("json", LegPatch), (c) =>
    c.json(route.updateLeg(ctxOf(c), c.var.tripId, c.req.param("id"), c.req.valid("json"))),
  )
  .delete("/legs/:id", (c) => {
    route.deleteLeg(ctxOf(c), c.var.tripId, c.req.param("id"));
    return c.body(null, 204);
  })

  // A Stopover: go via a place, or direct again (the answer has the changes that undo it).
  .post("/legs/:id/stopovers", zValidator("json", StopoverCreate), (c) =>
    c.json(stopovers.goVia(ctxOf(c), c.var.tripId, c.req.param("id"), c.req.valid("json")), 201),
  )
  .post("/legs/:id/direct", zValidator("json", StopoverRemove), (c) =>
    c.json(stopovers.goDirect(ctxOf(c), c.var.tripId, c.req.param("id"), c.req.valid("json").stopover)),
  )

  .post("/legs/:id/options", zValidator("json", LegOptionCreate), (c) =>
    c.json(route.createLegOption(ctxOf(c), c.var.tripId, c.req.param("id"), c.req.valid("json")), 201),
  )
  .patch("/leg-options/:id", zValidator("json", LegOptionPatch), (c) =>
    c.json(route.updateLegOption(ctxOf(c), c.var.tripId, c.req.param("id"), c.req.valid("json"))),
  )
  .put("/leg-options/:id/booking", zValidator("json", LegOptionBooking), (c) =>
    c.json(route.bookLegOption(ctxOf(c), c.var.tripId, c.req.param("id"), c.req.valid("json"))),
  )
  .post("/leg-options/:id/select", (c) =>
    c.json(route.selectLegOption(ctxOf(c), c.var.tripId, c.req.param("id"))),
  )
  .delete("/leg-options/:id", (c) => {
    route.deleteLegOption(ctxOf(c), c.var.tripId, c.req.param("id"));
    return c.body(null, 204);
  })

  .post("/leg-options/:id/segments", zValidator("json", SegmentCreate), (c) =>
    c.json(route.createSegment(ctxOf(c), c.var.tripId, c.req.param("id"), c.req.valid("json")), 201),
  )
  .patch("/segments/:id", zValidator("json", SegmentPatch), (c) =>
    c.json(route.updateSegment(ctxOf(c), c.var.tripId, c.req.param("id"), c.req.valid("json"))),
  )
  .delete("/segments/:id", (c) => {
    route.deleteSegment(ctxOf(c), c.var.tripId, c.req.param("id"));
    return c.body(null, 204);
  });
