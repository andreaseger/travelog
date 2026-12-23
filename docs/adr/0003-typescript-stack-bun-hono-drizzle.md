# One TypeScript stack: Bun, Hono, Drizzle on SQLite, React built with Vite+

Most of Travelog's work happens in the browser: the offline copy and queue of edits, the per-field merge (decision 39), the Google map, dragging Visits around, the Today screen. The server is thin: REST CRUD, a cache in front of Google Routes, the ICS feed, login and the MCP server. So the whole stack is TypeScript. The same zod schemas check REST request bodies, MCP tool inputs and forms, and the merge logic and domain rules (Conflicts, generated To-dos) live in one package that both the browser and the server use. TypeScript's union types also suit the domain: a Segment is a train, a flight or a bus, and a Visit is either an Idea or an Anchor.

| Concern | Choice |
|---|---|
| Runtime, package manager, server tests | **Bun** (`bun install`, workspaces, `bun --watch`, `bun test`) |
| HTTP server | **Hono** on Bun: plain REST under `/api`, plus `/mcp`, `/auth`, `/ics` and the built web app |
| Database | **SQLite** (WAL mode) through **Drizzle** v1 on `bun:sqlite` |
| Schema changes | The Drizzle TypeScript schema is the only source of truth, and migrations are never written by hand. `drizzle-kit push` in development. For production, `drizzle-kit generate` writes SQL migration files diffed from the schema; they are committed and reviewed, and the app applies them at startup. |
| Validation | zod schemas generated from the Drizzle tables, plus Hono's `zValidator` |
| Frontend | **React** single-page app with TanStack Router and TanStack Query; vite-plugin-pwa for the service worker, install manifest and share target; `@vis.gl/react-google-maps` behind the map interface from ADR 0002 |
| Toolchain | **Vite+**: `vp dev` / `vp build` for the web app, Oxlint and Oxfmt for the whole repo, and Vitest (`vp test`) for the web app only; `tsc` for type checking |
| Login | **better-auth**: passkeys, email magic link (sent through plain SMTP), and its OAuth 2.1 provider for MCP clients, via its Drizzle adapter |
| MCP | The official TypeScript MCP SDK over Streamable HTTP, mounted in Hono. Tools call the same service layer as the REST routes. |
| Deployment | One container built with podman from the `oven/bun` image. One replica with the `Recreate` strategy, a persistent volume for the database and attachments, and Litestream for continuous backups to S3 or MinIO. |

Repo layout:

```
apps/web         React + TanStack Router/Query, built by Vite+ into static files
apps/server      Hono on Bun: /api, /mcp, /auth, /ics; serves apps/web/dist
packages/domain  Drizzle schema, zod schemas, merge and To-do rules (shared)
```

## Considered options

- **Laravel Go** (first beta published 2026-12-02): batteries included and a single binary, but its 0.x auth has no passkeys, no magic link and no OAuth server, and there is no MCP support. Migrations are imperative and only run forward, and column names in queries are only checked at runtime. It is built around Inertia, where the server drives each page, which works against an offline-first PWA. Two languages would also mean keeping types in sync through OpenAPI. Worth another look after 1.0.
- **Laravel (PHP):** goes against three stated preferences: a compile-time type checker, no ORM, and declarative schema changes.
- **Go with sqlc and Atlas:** compiled and lean, but we would build login, passkeys and OAuth ourselves, and couldn't share the merge rules with the browser.
- **Next.js / TanStack Start:** their strength is rendering pages on the server, which doesn't help an app that sits behind a login and has to work offline. They also steer you towards RPC "server functions" rather than REST. Our API has more consumers than the PWA (MCP agents, OAuth clients, the ICS feed, share links), so it shouldn't depend on how a frontend framework builds and deploys.
- **`Bun.serve` routes without Hono:** routing and path parameters work, but we would write middleware chaining, typed validation, route grouping and a typed client ourselves. Hono is about 14 KB, uses the same web-standard Request/Response, and its `hc<AppType>` client gives the web app typed calls over plain REST URLs without code generation. It also runs on Node if Bun ever gets in the way.
- **Kysely + sqlite3def or Atlas + kysely-codegen:** plain SQL as the schema, but three tools to wire together, and neither schema tool detects renames. Drizzle does all three in one package and asks whether a change is a rename.
- **Node.js:** the safer long-term runtime, but Bun gives a faster development loop and built-in SQLite. Hono and Drizzle both run on Node, so switching later is cheap.
- **Vite+ for everything:** Vite+ manages only Node as a runtime, and Vitest runs in Node, which can't load `bun:sqlite`. So Bun stays the runtime, package manager and server test runner, and mise keeps managing tool versions instead of `vp env`.

## Consequences

- **Tests are split:** `bun test` for `apps/server` and `packages/domain` against a real SQLite file; `vp test` (Vitest, including browser mode for the offline and service-worker parts) for `apps/web`. Node is still needed in development for the Vite+ tools; the production image only needs Bun.
- **Version risk:** Drizzle v1 is a release candidate and Vite+ is in beta. We start on Drizzle v1 rather than migrate from 0.x later. One v1 change to know: the `bun:sqlite` client must be created with `safeIntegers: true`.
- **Schema changes:** rename prompts from `drizzle-kit generate` must be answered carefully. Backfilling data goes in a custom migration (`drizzle-kit generate --custom`).
- **One process writes to the database.** Never run two pods against the same SQLite file. That's why the deployment uses one replica with `Recreate` rather than rolling updates.
- **Attachments** (superseded by [ADR 0008](0008-documents-live-in-paperless.md): files stay in Paperless) live on the same persistent volume as the database. Litestream only backs up SQLite, so attachments need their own backup, for example a nightly restic or rclone job.
