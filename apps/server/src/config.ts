import { readFileSync } from "node:fs";
import { z } from "zod";

const DEV_SECRET = "travelog-dev-only-secret-0f3a9c2e7b1d4a68";

/** An optional http(s) address, without the slash at its end. */
const WebUrl = z
  .union([z.literal(""), z.url({ protocol: /^https?$/ })])
  .optional()
  .transform((v) => v?.replace(/\/+$/, "") || undefined);

const Env = z.object({
  PORT: z.coerce.number().default(3000),
  /**
   * Public URL the app is reached at, e.g. https://travelog.tailnet.ts.net. Also the OAuth issuer
   * (BASE_URL/api/auth) and MCP resource (BASE_URL/mcp), so it must be https except on localhost.
   */
  BASE_URL: z.string().url().default("http://localhost:3000"),
  DATABASE_PATH: z.string().default(".data/travelog.sqlite"),
  /** Directory with the built web app; served at / when it exists. */
  WEB_DIST: z.string().default(new URL("../../web/dist", import.meta.url).pathname),
  /** Folder with the SQL migrations; the bundled server in the container sets it. */
  MIGRATIONS_DIR: z.string().optional(),
  /** The city list for name suggestions (scripts/build-cities.ts); the container sets it. */
  CITIES_PATH: z.string().default(new URL("../data/cities.json", import.meta.url).pathname),
  /** Browser key for the Maps JavaScript API; sent to the web app, so restrict it by HTTP referrer. */
  GOOGLE_MAPS_API_KEY: z
    .string()
    .optional()
    .transform((v) => v || undefined),
  /**
   * Server key for Places API (New) and Routes API; never leaves the server. Restrict it to those
   * two APIs (and the server's IP). Without it, place search and Google travel times are off.
   */
  GOOGLE_SERVER_API_KEY: z
    .string()
    .optional()
    .transform((v) => v || undefined),
  /**
   * Maps on open data, no key needed: place search (Photon, Nominatim), walking and driving times
   * (Valhalla), suggested Ideas (Wikivoyage) and the map itself (OpenFreeMap, loaded by the browser).
   * "0" turns all of it off (tests, or a server that must not call out).
   */
  OPEN_DATA: z
    .enum(["0", "1"])
    .default("1")
    .transform((v) => v === "1"),
  /** A Photon of one's own for place search, instead of the public one, which throttles heavy use. */
  PHOTON_URL: WebUrl,
  /**
   * Paperless-ngx for Documents (docs/paperless.md): its address as this server reaches it, and the
   * API token of a Paperless user of its own. The token never leaves the server. PAPERLESS_TOKEN_FILE
   * reads it from a file instead. Without PAPERLESS_URL there are no Documents in the app.
   */
  PAPERLESS_URL: WebUrl,
  PAPERLESS_TOKEN: z
    .string()
    .trim()
    .optional()
    .transform((v) => v || undefined),
  PAPERLESS_TOKEN_FILE: z
    .string()
    .optional()
    .transform((v) => v || undefined),
  /** Paperless as a browser reaches it, for "Open in Paperless", when that is another address. */
  PAPERLESS_PUBLIC_URL: WebUrl,
  /** The email of the one Travelog user who searches Paperless and gets its new documents in the Inbox. */
  PAPERLESS_USER: z
    .union([z.literal("").transform(() => undefined), z.string().trim().toLowerCase().pipe(z.email())])
    .optional(),
  /** The tag in Paperless that marks a document as one for travelling. */
  PAPERLESS_TAG: z.string().trim().min(1).max(100).default("Travel"),
  /** The largest file that can be uploaded to Paperless from here. */
  PAPERLESS_MAX_MB: z.coerce.number().min(1).max(100).default(25),
  /**
   * Lets the Android app update itself: a fine-grained GitHub token that may read the contents of
   * andreaseger/travelog, where the app is released (apps/android/README.md). It never leaves the
   * server, which passes the APK on. Without it the app offers no updates.
   */
  GITHUB_TOKEN: z
    .string()
    .trim()
    .optional()
    .transform((v) => v || undefined),
  /**
   * The Access Key of an application at unsplash.com/developers, to look for pictures of places. It never
   * leaves the server. Without it there is nothing to pick from; pictures picked before still show.
   */
  UNSPLASH_ACCESS_KEY: z
    .string()
    .trim()
    .optional()
    .transform((v) => v || undefined),
  /** e.g. smtps://user:pass@smtp.example.com:465. Without it, sign-in links are printed to the console. */
  SMTP_URL: z.string().optional(),
  MAIL_FROM: z.string().default("Travelog <travelog@localhost>"),
  /** Signs session cookies. Required (32+ random chars, e.g. `openssl rand -base64 32`) for an https BASE_URL. */
  AUTH_SECRET: z.string().min(32).default(DEV_SECRET),
  /** Comma-separated emails that may sign in. Empty: anyone with a working inbox can (dev only). */
  ALLOWED_EMAILS: z
    .string()
    .default("")
    .transform((s) =>
      s
        .split(",")
        .map((e) => e.trim().toLowerCase())
        .filter(Boolean),
    ),
  /**
   * Set to 1 behind exactly one reverse proxy (k8s ingress, Tailscale serve) that appends the client's
   * address to X-Forwarded-For, so sign-in rate limits count per client instead of per proxy. The
   * last entry is taken; with more proxies in front it would be another proxy's address. Never set
   * it without a proxy: clients could then pick their own address.
   */
  TRUST_PROXY: z
    .string()
    .optional()
    .transform((v) => v === "1"),
  /** Release version (YYYY.M.PATCH) and short commit, set by the container build; "dev" when run from a checkout. */
  TRAVELOG_VERSION: z.string().default("dev"),
  TRAVELOG_REVISION: z.string().default(""),
  /**
   * Set to 1 by the end-to-end tests: enables POST /api/test/login. Refused with NODE_ENV=production
   * or an https BASE_URL.
   */
  E2E: z
    .string()
    .optional()
    .transform((v) => v === "1"),
  /**
   * An email the sign-in page offers a one-click "Sign in as …" button for, on a dev server. Anyone who
   * can open the page can use it, so it is refused with NODE_ENV=production or an https BASE_URL.
   */
  DEV_LOGIN: z.union([z.literal("").transform(() => undefined), z.email().toLowerCase()]).optional(),
  NODE_ENV: z.string().optional(),
});

const Checked = Env.refine((c) => !(c.BASE_URL.startsWith("https://") && c.AUTH_SECRET === DEV_SECRET), {
  message: "Set AUTH_SECRET: the dev default must not sign sessions on a public BASE_URL",
  path: ["AUTH_SECRET"],
})
  .refine((c) => !(c.E2E && (c.NODE_ENV === "production" || c.BASE_URL.startsWith("https://"))), {
    message: "E2E=1 lets anyone sign in as anyone: never with NODE_ENV=production or an https BASE_URL",
    path: ["E2E"],
  })
  .refine((c) => !(c.DEV_LOGIN && (c.NODE_ENV === "production" || c.BASE_URL.startsWith("https://"))), {
    message:
      "DEV_LOGIN signs in anyone who opens the page: never with NODE_ENV=production or an https BASE_URL",
    path: ["DEV_LOGIN"],
  })
  .refine((c) => !(c.PAPERLESS_URL && !c.PAPERLESS_TOKEN && !c.E2E), {
    message: "PAPERLESS_URL needs PAPERLESS_TOKEN or PAPERLESS_TOKEN_FILE",
    path: ["PAPERLESS_TOKEN"],
  });

export type Config = z.infer<typeof Env>;

export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  const file = env.PAPERLESS_TOKEN_FILE;
  if (!file || env.PAPERLESS_TOKEN) return Checked.parse(env);
  return Checked.parse({ ...env, PAPERLESS_TOKEN: readFileSync(file, "utf8") });
}
