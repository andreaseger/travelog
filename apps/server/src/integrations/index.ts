import type { Config } from "../config.ts";
import { createFrankfurter } from "./frankfurter.ts";
import { createGooglePlaces } from "./google-places.ts";
import { createGoogleRoutes } from "./google-routes.ts";
import { createOsmPlaces } from "./osm-places.ts";
import { stackPlaces } from "./place-stack.ts";
import type { Integrations } from "./types.ts";

export type * from "./types.ts";
export { IntegrationError } from "./types.ts";

/**
 * The real providers. Places come from open data first and Google for the gaps (ADR 0005); Google
 * needs GOOGLE_SERVER_API_KEY, the rest no key.
 */
export function createIntegrations(config: Config, fetchFn: typeof fetch = fetch): Integrations {
  const key = config.GOOGLE_SERVER_API_KEY;
  const google = key ? createGooglePlaces(key, fetchFn) : null;
  const userAgent = `Travelog/${config.TRAVELOG_VERSION} (self-hosted trip planner)`;
  return {
    places: config.OPEN_PLACES ? stackPlaces(createOsmPlaces(userAgent, fetchFn), google, fetchFn) : google,
    routes: key ? createGoogleRoutes(key, fetchFn) : null,
    rates: createFrankfurter(fetchFn),
    fetch: fetchFn,
  };
}
