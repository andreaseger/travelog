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

export default defineConfig({
  plugins: [
    retireServiceWorker,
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
        globIgnores: ["**/noto-sans-*.woff2"],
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
