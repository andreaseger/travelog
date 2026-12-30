import { oauthProviderAuthServerMetadata } from "@better-auth/oauth-provider";
import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { z } from "zod";
import type { Db } from "@travelog/domain/db";
import type { MemberRole } from "@travelog/domain/schema";
import { API } from "./api-version.ts";
import { type Auth, MCP_SCOPES, mcpAvailable } from "./auth/auth.ts";
import { type Principal, requireAuth, type ResolvePrincipal } from "./auth/principal.ts";
import { meRoutes, testLoginRoutes } from "./auth/routes.ts";
import type { Config } from "./config.ts";
import { IntegrationError, type Integrations } from "./integrations/types.ts";
import { createMcpHandler } from "./mcp/server.ts";
import { idempotency, permission, tripMember } from "./routes/middleware.ts";
import { documentRoutes, paperlessRoutes } from "./routes/documents.ts";
import { androidRoutes } from "./routes/android.ts";
import { ideaRoutes } from "./routes/ideas.ts";
import { pictureRoutes, tripPictureRoutes } from "./routes/pictures.ts";
import { placeIdeaRoutes, placeRoutes } from "./routes/places.ts";
import { planRoutes } from "./routes/plan.ts";
import { routeRoutes } from "./routes/route.ts";
import { defaultsRoutes, ratesRoutes } from "./routes/settings.ts";
import { shareRoutes, sharingRoutes } from "./routes/sharing.ts";
import { tripRoutes } from "./routes/trips.ts";
import { type AppUpdate, createAppUpdate } from "./services/app-update.ts";
import { cachedGuides } from "./services/guide-cache.ts";
import { rememberedPictures } from "./services/pictures.ts";
import { cachedPlaces } from "./services/place-cache.ts";
import { withGuidePlaces } from "./services/suggestions.ts";
import { cachedTransitLines } from "./services/transit-cache.ts";
import { DomainError } from "./services/core.ts";
import { createDocuments, type Documents } from "./services/documents.ts";
import { tripCalendar, tripIdForIcsToken } from "./services/ics.ts";
import { setCityList } from "./services/nearness.ts";
import { tripKml } from "./services/kml.ts";

export type AppDeps = {
  db: Db;
  config: Config;
  auth: Auth;
  resolvePrincipal: ResolvePrincipal;
  /** Outside services (Google, exchange rates); anything left out is off. See src/integrations. */
  integrations?: Partial<Integrations>;
};
export type AppEnv = {
  Variables: Omit<AppDeps, "integrations"> & {
    integrations: Integrations;
    /** Documents in Paperless; null when it isn't set up. */
    documents: Documents | null;
    /** Newer versions of the Android app; null without GITHUB_TOKEN. */
    appUpdate: AppUpdate | null;
    principal: Principal;
    /** Set on /trips/:tripId routes once the principal is known to be a member. */
    tripId: string;
    role: MemberRole;
  };
};

const STATUS = { notFound: 404, invalid: 400, conflict: 409, forbidden: 403 } as const;

/** Builds the whole HTTP app. Tests call this with an in-memory database and use `app.request()`. */
export function createApp(deps: AppDeps) {
  const integrations: Integrations = {
    places: null,
    routes: [],
    rates: null,
    transit: null,
    guides: null,
    paperless: null,
    appReleases: null,
    pictures: null,
    fetch,
    ...deps.integrations,
  };
  // Whatever a source said about a place once is served from our database (ADR 0005).
  const guides = integrations.guides && cachedGuides(deps.db, integrations.guides);
  integrations.guides = guides;
  if (integrations.places && guides) integrations.places = withGuidePlaces(integrations.places, guides);
  if (integrations.places) integrations.places = cachedPlaces(deps.db, integrations.places);
  if (integrations.transit) integrations.transit = cachedTransitLines(deps.db, integrations.transit);
  if (integrations.pictures) integrations.pictures = rememberedPictures(integrations.pictures);
  setCityList(deps.config.CITIES_PATH);
  const { paperless } = integrations;
  const documents = paperless && createDocuments({ db: deps.db, config: deps.config, paperless });
  const appUpdate = integrations.appReleases && createAppUpdate(integrations.appReleases);
  const app = new Hono<AppEnv>();
  app.use(async (c, next) => {
    c.set("integrations", integrations);
    c.set("documents", documents);
    c.set("appUpdate", appUpdate);
    c.set("db", deps.db);
    c.set("config", deps.config);
    c.set("auth", deps.auth);
    c.set("resolvePrincipal", deps.resolvePrincipal);
    await next();
    // On every answer, the app's pages too. No other site may show Travelog in a frame (think of the page
    // that lets an agent in), and links out tell where from, but not the page: a Share link is a secret.
    // Google checks that address for the Maps key, so it can't be left out.
    const { headers } = c.res;
    if (!headers.has("content-security-policy"))
      c.header("content-security-policy", "frame-ancestors 'none'");
    c.header("x-content-type-options", "nosniff");
    c.header("referrer-policy", "strict-origin-when-cross-origin");
  });
  app.onError((err, c) => {
    if (err instanceof DomainError) return c.json({ error: err.message }, STATUS[err.kind]);
    if (err instanceof IntegrationError) return c.json({ error: err.message }, err.status);
    // A client-made id that already exists.
    if (err.message.includes("UNIQUE constraint failed")) return c.json({ error: "Already exists" }, 409);
    console.error(err);
    return c.json({ error: "Internal error" }, 500);
  });

  // better-auth: magic link, passkeys, session, and the OAuth server for MCP (see src/auth/auth.ts).
  app.on(["GET", "POST"], "/api/auth/*", (c) => deps.auth.handler(c.req.raw));
  if (deps.config.E2E) app.route("/api/test", testLoginRoutes(deps.auth, integrations.paperless));

  // MCP: the server itself, and the discovery documents a client like Claude reads to sign in
  // (RFC 9728 protected resource metadata, RFC 8414 authorization server metadata at the issuer
  // /api/auth). The OAuth endpoints themselves live under /api/auth/oauth2/*.
  if (mcpAvailable(deps.config)) {
    const mcp = createMcpHandler({ ...deps, documents, integrations });
    app.on(["GET", "POST", "DELETE"], "/mcp", (c) => mcp(c.req.raw));
    app.get("/.well-known/oauth-protected-resource/*", async (c) => {
      const res = await deps.auth.handler(c.req.raw);
      if (!res.ok) return res;
      // better-auth leaves `offline_access` out. T3 Code asks for exactly the scopes listed here, so
      // without it, it gets no refresh token and is signed out when the access token expires.
      const headers = new Headers(res.headers);
      headers.delete("content-length");
      return Response.json({ ...(await res.json()), scopes_supported: MCP_SCOPES }, { headers });
    });
    const authServerMetadata = oauthProviderAuthServerMetadata(deps.auth);
    app.get("/.well-known/oauth-authorization-server/*", (c) => authServerMetadata(c.req.raw));
  } else {
    console.warn("MCP is off: BASE_URL must be https (or http on localhost) for OAuth.");
  }

  // The ICS feed: no login, the secret token in the URL is the key.
  app.get("/ics/:file", (c) => {
    const file = c.req.param("file");
    if (!file.endsWith(".ics")) return c.notFound();
    const tripId = tripIdForIcsToken(deps, file.slice(0, -".ics".length));
    return c.body(tripCalendar(deps, tripId, deps.config.BASE_URL), 200, {
      "content-type": "text/calendar; charset=utf-8",
      "cache-control": "private, max-age=300",
    });
  });

  const api = new Hono<AppEnv>()
    .get("/health", (c) =>
      c.json({
        ok: true,
        version: deps.config.TRAVELOG_VERSION,
        revision: deps.config.TRAVELOG_REVISION,
        /** Whether the Android app and this server understand each other. */
        api: API,
      }),
    )
    // Public settings the web app needs at runtime. Nothing secret here: the Maps key is a browser key.
    .get("/config", (c) =>
      c.json({
        openMap: deps.config.OPEN_DATA,
        /** The email a dev server signs in with one click, or null. */
        devLogin: deps.config.DEV_LOGIN ?? null,
        googleMapsApiKey: deps.config.GOOGLE_MAPS_API_KEY ?? null,
        /** Place search and details; pasted map links work without. */
        placesEnabled: integrations.places !== null,
        /** The travel guide can be asked for Ideas; they are looked up like places. */
        suggestionsEnabled: integrations.places !== null && integrations.guides !== null,
        /** There are pictures to look for (GET /pictures). */
        picturesEnabled: integrations.pictures !== null,
        /** Google can be asked for places that open data misses. */
        googlePlaces: integrations.places !== null && !!deps.config.GOOGLE_SERVER_API_KEY,
        /** Where an agent connects, or null when MCP is off (BASE_URL isn't https or localhost). */
        mcpUrl: mcpAvailable(deps.config) ? `${new URL(deps.config.BASE_URL).origin}/mcp` : null,
      }),
    )
    // Takes no email from the client: only the one in DEV_LOGIN can be signed in this way.
    .post("/dev/login", (c) => {
      const email = deps.config.DEV_LOGIN;
      if (!email) return c.notFound();
      return deps.auth.api.e2eLogin({ body: { email }, headers: c.req.raw.headers, asResponse: true });
    })
    .route("/", meRoutes)
    .use("/places/*", requireAuth)
    .route("/places", placeRoutes)
    .route("/share", shareRoutes)
    .use("/defaults/*", requireAuth, permission)
    .route("/defaults", defaultsRoutes)
    .use("/ideas/*", requireAuth, permission, idempotency)
    .route("/ideas", ideaRoutes)
    .use("/pictures/*", requireAuth)
    .route("/pictures", pictureRoutes)
    .use("/rates/*", requireAuth)
    .route("/rates", ratesRoutes)
    .use("/documents/*", requireAuth)
    .route("/documents", paperlessRoutes)
    .use("/android/*", requireAuth)
    .route("/android", androidRoutes)
    // "/x/*" also matches "/x". Order matters: unknown Trips are a 404 before any 403.
    .use("/trips/*", requireAuth)
    .use("/trips/:tripId/*", tripMember)
    .use("/trips/*", permission, idempotency)
    .route("/trips", tripRoutes)
    .route("/trips/:tripId", routeRoutes)
    .route("/trips/:tripId", planRoutes)
    .route("/trips/:tripId", tripPictureRoutes)
    .route("/trips/:tripId", placeIdeaRoutes)
    .route("/trips/:tripId", sharingRoutes)
    .route("/trips/:tripId", documentRoutes)
    .get(
      "/trips/:tripId/export.kml",
      zValidator("query", z.object({ by: z.enum(["day", "destination"]).default("day") })),
      (c) => {
        const { by } = c.req.valid("query");
        const kml = tripKml({ db: c.var.db, principal: c.var.principal }, c.var.tripId, by);
        return c.body(kml, 200, {
          "content-type": "application/vnd.google-earth.kml+xml; charset=utf-8",
          "content-disposition": `attachment; filename="trip-by-${by}.kml"`,
        });
      },
    );

  const routes = app.route("/api", api);
  return routes;
}

export type AppType = ReturnType<typeof createApp>;
