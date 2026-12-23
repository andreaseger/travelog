import type { AppType } from "@travelog/server";
import { hc } from "hono/client";

/** Typed client for the REST API: `api.api.health.$get()`. */
export const api = hc<AppType>("/");
