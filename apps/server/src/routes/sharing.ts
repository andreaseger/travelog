import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../app.ts";
import { DateString } from "../services/inputs.ts";
import { sharedDayPlan, sharedOverview, tripIdForShareToken } from "../services/share.ts";
import {
  enableShareLink,
  inviteCoeditor,
  listMembers,
  removeMember,
  requireOwner,
  revokeShareLink,
  rotateIcsToken,
  setIcsVisits,
  sharingLinks,
  withdrawInvite,
} from "../services/sharing.ts";
import { getTrip } from "../services/trips.ts";
import { ctxOf } from "./middleware.ts";

/** Co-editors, the Share link and the ICS feed of one Trip (mounted at /trips/:tripId). Owner only. */
export const sharingRoutes = new Hono<AppEnv>()
  // "/sharing/*" also matches "/sharing".
  .use("/sharing/*", async (c, next) => {
    requireOwner(ctxOf(c), c.var.role);
    await next();
  })
  .get("/sharing", (c) => {
    const ctx = ctxOf(c);
    const links = sharingLinks(c.var.config.BASE_URL, getTrip(ctx.db, c.var.tripId));
    return c.json({ ...links, ...listMembers(ctx, c.var.tripId) });
  })
  .post("/sharing/members", zValidator("json", z.object({ email: z.email() })), (c) =>
    c.json(inviteCoeditor(ctxOf(c), c.var.tripId, c.req.valid("json").email), 201),
  )
  .delete("/sharing/members/:userId", (c) => {
    removeMember(ctxOf(c), c.var.tripId, c.req.param("userId"));
    return c.body(null, 204);
  })
  .delete("/sharing/invites/:id", (c) => {
    withdrawInvite(ctxOf(c), c.var.tripId, c.req.param("id"));
    return c.body(null, 204);
  })
  .post("/sharing/link", (c) =>
    c.json(sharingLinks(c.var.config.BASE_URL, enableShareLink(ctxOf(c), c.var.tripId))),
  )
  .delete("/sharing/link", (c) =>
    c.json(sharingLinks(c.var.config.BASE_URL, revokeShareLink(ctxOf(c), c.var.tripId))),
  )
  .patch("/sharing/ics", zValidator("json", z.object({ visits: z.boolean() })), (c) =>
    c.json(
      sharingLinks(c.var.config.BASE_URL, setIcsVisits(ctxOf(c), c.var.tripId, c.req.valid("json").visits)),
    ),
  )
  .post("/sharing/ics/rotate", (c) =>
    c.json(sharingLinks(c.var.config.BASE_URL, rotateIcsToken(ctxOf(c), c.var.tripId))),
  );

/** The read-only Share link view: no login, the token is the key (mounted at /share). */
export const shareRoutes = new Hono<AppEnv>()
  .use(async (c, next) => {
    await next();
    c.header("x-robots-tag", "noindex");
    c.header("cache-control", "private, no-store");
  })
  .get("/:token", (c) => {
    const tripId = tripIdForShareToken(c.var, c.req.param("token"));
    return c.json(sharedOverview(c.var, tripId));
  })
  .get("/:token/days/:date", zValidator("param", z.object({ token: z.string(), date: DateString })), (c) => {
    const { token, date } = c.req.valid("param");
    return c.json(sharedDayPlan(c.var, tripIdForShareToken(c.var, token), date));
  });
