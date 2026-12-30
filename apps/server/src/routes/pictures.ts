import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../app.ts";
import { PictureOf, PicturePick } from "../services/inputs.ts";
import { pickedPicture, requirePictures, setPicture } from "../services/pictures.ts";
import { ctxOf } from "./middleware.ts";

/** Pictures to pick from (mounted at /pictures). The key for Unsplash stays here; the apps only get results. */
export const pictureRoutes = new Hono<AppEnv>().get(
  "/",
  zValidator("query", z.object({ q: z.string().trim().min(1).max(200) })),
  async (c) => {
    const found = await requirePictures(c.var.integrations.pictures).search(c.req.valid("query").q);
    return c.json(found.map(({ reportTo: _r, ...picture }) => picture));
  },
);

/** The pictures on one Trip (mounted at /trips/:tripId). */
export const tripPictureRoutes = new Hono<AppEnv>().put(
  "/picture",
  zValidator("json", z.intersection(PictureOf, PicturePick)),
  async (c) => {
    const { photoId, ...what } = c.req.valid("json");
    setPicture(ctxOf(c), c.var.tripId, what, await pickedPicture(c.var.integrations.pictures, photoId));
    return c.body(null, 204);
  },
);
