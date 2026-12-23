import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import type { AppEnv } from "../app.ts";
import { DefaultsPatch } from "../services/inputs.ts";
import { currenciesInUse, latestRates } from "../services/money.ts";
import { getDefaults, updateDefaults } from "../services/settings.ts";
import { ctxOf } from "./middleware.ts";

/** The defaults for all Trips (mounted at /defaults). */
export const defaultsRoutes = new Hono<AppEnv>()
  .get("/", (c) => c.json(getDefaults(ctxOf(c), c.var.config)))
  .patch("/", zValidator("json", DefaultsPatch), (c) =>
    c.json(updateDefaults(ctxOf(c), c.var.config, c.req.valid("json"))),
  );

/** The latest known exchange rates, as units per euro (mounted at /rates). */
export const ratesRoutes = new Hono<AppEnv>().get("/", async (c) =>
  c.json({ perEuro: await latestRates(c.var.db, c.var.integrations.rates, currenciesInUse(ctxOf(c))) }),
);
