import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import type { AppEnv } from "../app.ts";
import { PicturePick, SpotCreate, SpotFromPlace, SpotOther, SpotPatch } from "../services/inputs.ts";
import { pickedPicture } from "../services/pictures.ts";
import { createSpotFromPlace } from "../services/places.ts";
import * as spots from "../services/spots.ts";
import { ctxOf } from "./middleware.ts";

/** All Ideas, whichever Trip they are on (mounted at /ideas). The ids are those of the spots. */
export const ideaRoutes = new Hono<AppEnv>()
  .get("/", (c) => c.json(spots.listSpots(ctxOf(c))))
  .post("/", zValidator("json", SpotCreate), (c) =>
    c.json(spots.createSpot(ctxOf(c), c.req.valid("json")), 201),
  )
  .post("/from-place", zValidator("json", SpotFromPlace), async (c) =>
    c.json(await createSpotFromPlace(ctxOf(c), c.var.integrations, c.req.valid("json")), 201),
  )
  .patch("/:id", zValidator("json", SpotPatch), (c) =>
    c.json(spots.updateSpot(ctxOf(c), c.req.param("id"), c.req.valid("json"))),
  )
  .put("/:id/picture", zValidator("json", PicturePick), async (c) => {
    const picture = await pickedPicture(c.var.integrations.pictures, c.req.valid("json").photoId);
    return c.json(spots.updateSpot(ctxOf(c), c.req.param("id"), { picture }));
  })
  .delete("/:id", (c) => {
    spots.deleteSpot(ctxOf(c), c.req.param("id"));
    return c.body(null, 204);
  })
  // "Same place?": yes makes them one (it can't be undone), no isn't asked again.
  .post("/:id/merge", zValidator("json", SpotOther), (c) =>
    c.json(spots.mergeSpots(ctxOf(c), c.req.param("id"), c.req.valid("json").other)),
  )
  .post("/:id/keep-apart", zValidator("json", SpotOther), (c) => {
    spots.keepApart(ctxOf(c), c.req.param("id"), c.req.valid("json").other);
    return c.body(null, 204);
  });
