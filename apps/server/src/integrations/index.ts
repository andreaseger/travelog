import type { Config } from "../config.ts";
import { createFrankfurter } from "./frankfurter.ts";
import { createGooglePlaces } from "./google-places.ts";
import { createGoogleRoutes } from "./google-routes.ts";
import type { Integrations } from "./types.ts";

export type * from "./types.ts";
export { IntegrationError } from "./types.ts";

/** The real providers. Google needs GOOGLE_SERVER_API_KEY; exchange rates need no key. */
export function createIntegrations(config: Config, fetchFn: typeof fetch = fetch): Integrations {
  const key = config.GOOGLE_SERVER_API_KEY;
  return {
    places: key ? createGooglePlaces(key, fetchFn) : null,
    routes: key ? createGoogleRoutes(key, fetchFn) : null,
    rates: createFrankfurter(fetchFn),
    fetch: fetchFn,
  };
}
