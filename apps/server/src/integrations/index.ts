import type { Config } from "../config.ts";
import { createAppReleases } from "./app-releases.ts";
import {
  E2E_APP_RELEASES,
  E2E_DOCUMENTS,
  E2E_GUIDES,
  E2E_PLACES,
  E2E_RATES,
  E2E_TRANSIT_LINES,
  fakeGuides,
  fakePaperless,
  fakePictures,
  fakePlaces,
  fakeRates,
  fakeTransitLines,
} from "./fakes.ts";
import { createFrankfurter } from "./frankfurter.ts";
import { createGooglePlaces } from "./google-places.ts";
import { createGoogleRoutes } from "./google-routes.ts";
import { createOsmPlaces } from "./osm-places.ts";
import { createOverpass } from "./overpass.ts";
import { createValhalla } from "./valhalla.ts";
import { createPaperless } from "./paperless.ts";
import { stackPlaces } from "./place-stack.ts";
import type { Integrations } from "./types.ts";
import { createUnsplash } from "./unsplash.ts";
import { createWikivoyage } from "./wikivoyage.ts";

export type * from "./types.ts";
export { IntegrationError } from "./types.ts";

/**
 * The real providers (ADR 0005). Places and walking and driving times come from open data first;
 * Google fills the gaps (places that misses, transit times) and needs GOOGLE_SERVER_API_KEY.
 */
export function createIntegrations(config: Config, fetchFn: typeof fetch = fetch): Integrations {
  const key = config.GOOGLE_SERVER_API_KEY;
  const google = key ? createGooglePlaces(key, fetchFn) : null;
  const userAgent = `Travelog/${config.TRAVELOG_VERSION} (self-hosted trip planner)`;
  const open = config.OPEN_DATA
    ? stackPlaces(createOsmPlaces(userAgent, fetchFn, config.PHOTON_URL), google, fetchFn)
    : null;
  // Fair use asks for a name of the program; this one says nothing about whose server it is.
  const program = "trip-planner/1.0";
  return {
    places: open ?? google ?? (config.E2E ? fakePlaces(E2E_PLACES) : null),
    routes: [
      ...(config.OPEN_DATA ? [createValhalla(userAgent, fetchFn)] : []),
      ...(key ? [createGoogleRoutes(key, fetchFn)] : []),
    ],
    rates: config.E2E ? fakeRates(E2E_RATES) : createFrankfurter(fetchFn),
    transit: config.OPEN_DATA
      ? createOverpass(program, fetchFn)
      : config.E2E
        ? fakeTransitLines(E2E_TRANSIT_LINES)
        : null,
    guides: config.OPEN_DATA
      ? createWikivoyage(program, fetchFn)
      : config.E2E
        ? fakeGuides(E2E_GUIDES)
        : null,
    paperless:
      config.PAPERLESS_URL && config.PAPERLESS_TOKEN
        ? createPaperless({ url: config.PAPERLESS_URL, token: config.PAPERLESS_TOKEN }, fetchFn)
        : config.E2E && config.PAPERLESS_USER
          ? fakePaperless(E2E_DOCUMENTS)
          : null,
    appReleases: config.GITHUB_TOKEN
      ? createAppReleases(config.GITHUB_TOKEN, userAgent, fetchFn)
      : config.E2E
        ? E2E_APP_RELEASES
        : null,
    pictures: config.E2E
      ? fakePictures(config.BASE_URL)
      : config.UNSPLASH_ACCESS_KEY
        ? createUnsplash(config.UNSPLASH_ACCESS_KEY, fetchFn)
        : null,
    fetch: fetchFn,
  };
}
