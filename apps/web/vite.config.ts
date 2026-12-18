import { tanstackRouter } from "@tanstack/router-plugin/vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";
import { defineConfig } from "vite-plus";

/** The ink of the design tokens: the logo's tile, the splash screen and the status bar. */
const ink = "#0f1216";

export default defineConfig({
  define: { "import.meta.env.VITE_BUILD_ID": JSON.stringify(new Date().toISOString()) },
  plugins: [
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
        theme_color: ink,
        background_color: ink,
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
        globPatterns: ["**/*.{js,css,html,svg,png,ico,woff2}"],
        // The CJK fonts are hundreds of unicode-range slices: cached when first used (below).
        globIgnores: ["**/noto-sans-*.woff2"],
        navigateFallback: "/index.html",
        navigateFallbackDenylist: [/^\/api\//, /^\/mcp/, /^\/ics\//, /^\/\.well-known\//],
        cleanupOutdatedCaches: true,
        // The first install takes over the open page at once (later versions wait for Reload).
        clientsClaim: true,
        runtimeCaching: [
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
    port: 5173,
    proxy: { "/api": "http://localhost:3000" },
  },
  test: {
    include: ["src/**/*.test.{ts,tsx}"],
  },
});
