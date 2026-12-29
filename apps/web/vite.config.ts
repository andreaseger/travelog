import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { tanstackRouter } from "@tanstack/router-plugin/vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";
import { defineConfig, type Plugin } from "vite-plus";

/** `ground` of the design tokens in light: the splash screen and the status bar. */
const ground = "#ffffff";

/** Where `vp dev` sends server requests. */
const apiUrl = process.env.API_URL ?? "http://localhost:3000";
/**
 * The https address the dev server is reached at through a proxy (e.g. Tailscale serve), if any:
 * Vite then accepts that host and runs hot reload over the proxy's port.
 */
const publicUrl = process.env.DEV_PUBLIC_URL ? new URL(process.env.DEV_PUBLIC_URL) : undefined;

/**
 * In `vp dev`, /sw.js is a worker that removes itself and reloads its pages. A browser that ran a
 * production build on the same address otherwise keeps serving that build's cached app shell.
 */
const retireServiceWorker: Plugin = {
  name: "travelog:retire-service-worker",
  apply: "serve",
  configureServer(server) {
    server.middlewares.use("/sw.js", (_req, res) => {
      res.setHeader("content-type", "text/javascript");
      res.setHeader("cache-control", "no-cache");
      res.end(`self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil((async () => {
  await self.registration.unregister();
  for (const client of await self.clients.matchAll({ type: "window" })) client.navigate(client.url);
})()));`);
    });
  },
};

const pdfjs = dirname(createRequire(import.meta.url).resolve("pdfjs-dist/package.json"));
/** Its address changes with the version, so browsers may keep it for good like the other assets. */
const pdfjsFiles = `assets/pdfjs-${JSON.parse(readFileSync(join(pdfjs, "package.json"), "utf8")).version}/`;

/**
 * What pdf.js fetches only for some PDFs, from our own server: the character maps and fonts of files
 * that bring none (many East Asian tickets), and the decoders of rare image formats.
 */
const servePdfjsFiles: Plugin = {
  name: "travelog:pdfjs-files",
  config: () => ({ define: { __PDFJS_FILES__: JSON.stringify(`/${pdfjsFiles}`) } }),
  configureServer(server) {
    server.middlewares.use(`/${pdfjsFiles}`, (req, res, next) => {
      const [, folder, file] = /^\/(cmaps|standard_fonts|wasm)\/([\w.-]+)$/.exec(req.url ?? "") ?? [];
      if (!folder || !file) return next();
      if (file.endsWith(".wasm")) res.setHeader("content-type", "application/wasm");
      res.end(readFileSync(join(pdfjs, folder, file)));
    });
  },
  generateBundle() {
    for (const folder of ["cmaps", "standard_fonts", "wasm"])
      for (const file of readdirSync(join(pdfjs, folder)))
        this.emitFile({
          type: "asset",
          fileName: `${pdfjsFiles}${folder}/${file}`,
          source: readFileSync(join(pdfjs, folder, file)),
        });
  },
};

export default defineConfig({
  plugins: [
    retireServiceWorker,
    servePdfjsFiles,
    tanstackRouter({ target: "react", autoCodeSplitting: true }),
    react(),
    // Installable app with an offline app shell. The service worker only runs in production
    // builds (`vp build`, the e2e server, the container); `bun run dev` has none.
    VitePWA({
      registerType: "prompt",
      injectRegister: false,
      manifest: {
        id: "/",
        name: "Travelog",
        short_name: "Travelog",
        description: "Plan long multi-city trips, and follow the plan on the road.",
        start_url: "/",
        scope: "/",
        display: "standalone",
        theme_color: ground,
        background_color: ground,
        icons: [
          { src: "/pwa-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
          { src: "/pwa-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
          { src: "/pwa-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
          { src: "/pwa-monochrome-512.png", sizes: "512x512", type: "image/png", purpose: "monochrome" },
        ],
        // Sharing a link from another app opens /share-target, which saves it to the Inbox.
        share_target: {
          action: "/share-target",
          method: "GET",
          params: { title: "title", text: "text", url: "url" },
        },
      },
      workbox: {
        globPatterns: ["**/*.{js,mjs,css,html,svg,png,ico,woff2}"],
        // The CJK fonts are hundreds of unicode-range slices: cached when first used (below).
        // So are the extra files of pdf.js; pdf.js itself is there from the start, for kept Documents.
        globIgnores: ["**/noto-sans-*.woff2", "**/pdfjs-*/**"],
        navigateFallback: "/index.html",
        navigateFallbackDenylist: [/^\/api\//, /^\/mcp/, /^\/ics\//, /^\/\.well-known\//],
        cleanupOutdatedCaches: true,
        // The first install takes over the open page at once (later versions wait for Reload).
        clientsClaim: true,
        runtimeCaching: [
          // The open map: tiles seen once stay on the phone. Their address changes with each new
          // map build, which the tile list (/planet) announces.
          {
            urlPattern: /^https:\/\/tiles\.openfreemap\.org\/planet\/.+\.pbf$/,
            handler: "CacheFirst",
            options: {
              cacheName: "map-tiles",
              expiration: { maxEntries: 3000, maxAgeSeconds: 90 * 24 * 60 * 60, purgeOnQuotaError: true },
            },
          },
          {
            // The high-speed railways on the map with public transport: half a megabyte, only for who has it on.
            urlPattern: ({ url, sameOrigin }) =>
              sameOrigin && /^\/(assets\/high-speed-rail-|api\/high-speed-rail\/lines$)/.test(url.pathname),
            handler: "CacheFirst",
            options: { cacheName: "map-railways", expiration: { maxEntries: 2 } },
          },
          {
            // The shade of the hills in the map style "Outdoors".
            urlPattern: /^https:\/\/tiles\.mapterhorn\.com\/.+\.webp$/,
            handler: "CacheFirst",
            options: {
              cacheName: "map-hills",
              expiration: { maxEntries: 500, maxAgeSeconds: 90 * 24 * 60 * 60, purgeOnQuotaError: true },
            },
          },
          {
            urlPattern: /^https:\/\/tiles\.openfreemap\.org\/(planet$|fonts\/)/,
            handler: "StaleWhileRevalidate",
            options: { cacheName: "map-style", expiration: { maxEntries: 200 } },
          },
          {
            urlPattern: ({ url, sameOrigin }) =>
              sameOrigin && /\/assets\/noto-sans-.*\.woff2$/.test(url.pathname),
            handler: "CacheFirst",
            options: {
              cacheName: "cjk-fonts",
              expiration: { maxEntries: 600, maxAgeSeconds: 365 * 24 * 60 * 60 },
            },
          },
          {
            urlPattern: ({ url, sameOrigin }) => sameOrigin && /\/assets\/pdfjs-/.test(url.pathname),
            handler: "CacheFirst",
            options: { cacheName: "pdfjs-files", expiration: { maxEntries: 60 } },
          },
        ],
      },
    }),
  ],
  server: {
    port: Number(process.env.WEB_PORT ?? 5173),
    strictPort: true,
    proxy: Object.fromEntries(["/api", "/mcp", "/ics", "/.well-known"].map((path) => [path, apiUrl])),
    ...(publicUrl && {
      allowedHosts: [publicUrl.hostname],
      hmr: { protocol: "wss", host: publicUrl.hostname, clientPort: Number(publicUrl.port || 443) },
    }),
  },
  test: {
    include: ["src/**/*.test.{ts,tsx}"],
  },
});
