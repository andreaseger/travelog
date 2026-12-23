import { zValidator } from "@hono/zod-validator";
import { type Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import type { AppEnv } from "../app.ts";
import { BROWSER_IMAGES } from "../integrations/paperless.ts";
import { DomainError } from "../services/core.ts";
import { DocumentLink, DocumentOwnerRef, DocumentSearch, PaperlessId } from "../services/inputs.ts";
import { ctxOf } from "./middleware.ts";

/** Off (no PAPERLESS_URL) means none of this exists. */
function documents(c: Context<AppEnv>) {
  const found = c.var.documents;
  if (!found) throw new DomainError("notFound", "Documents are not set up on this server");
  return found;
}

/** What the app shows itself; anything else is only ever downloaded. */
const SHOWN = new Set([...BROWSER_IMAGES, "application/pdf"]);

/**
 * Headers for a file that somebody else made and that comes from our own address: never run, never
 * guessed at, never kept by the browser or a proxy (the app keeps files for offline itself, and
 * signing out clears those).
 */
export function fileHeaders(file: { mime: string; size: number | null; title: string }) {
  const safe = SHOWN.has(file.mime);
  const name = encodeURIComponent(file.title).replace(
    /['()*]/g,
    (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return {
    "content-type": safe ? file.mime : "application/octet-stream",
    "content-disposition": `${safe ? "inline" : "attachment"}; filename*=UTF-8''${name}`,
    "x-content-type-options": "nosniff",
    "content-security-policy": "default-src 'none'; sandbox; frame-ancestors 'none'",
    "cross-origin-resource-policy": "same-origin",
    "cache-control": "private, no-store",
    ...(file.size === null ? {} : { "content-length": String(file.size) }),
  };
}

const Dismissed = zValidator(
  "param",
  z.object({ paperlessId: z.coerce.number().pipe(PaperlessId), tripId: z.string() }),
);

/** For the user whose Paperless it is, and before a Trip is chosen (mounted at /documents). */
export const paperlessRoutes = new Hono<AppEnv>()
  /** Whether there are Documents at all, and whether this user may search Paperless. */
  .get("/access", (c) => {
    const access = c.var.documents?.access(c.var.principal);
    return c.json(access ? { enabled: true, ...access } : { enabled: false, mayChoose: false, maxBytes: 0 });
  })
  .get("/status", async (c) => c.json(await documents(c).status(ctxOf(c))));

/** The Documents of one Trip (mounted at /trips/:tripId). */
export const documentRoutes = new Hono<AppEnv>()
  .get("/documents", (c) => c.json(documents(c).list(ctxOf(c), c.var.tripId)))
  .post("/documents", zValidator("json", DocumentLink), async (c) =>
    c.json(await documents(c).link(ctxOf(c), c.var.tripId, c.req.valid("json")), 201),
  )
  .get("/documents/search", zValidator("query", DocumentSearch), async (c) => {
    const { q, ...owner } = c.req.valid("query");
    return c.json(await documents(c).search(ctxOf(c), c.var.tripId, owner, q));
  })
  .get("/documents/suggestions", zValidator("query", DocumentOwnerRef), async (c) =>
    c.json(await documents(c).suggest(ctxOf(c), c.var.tripId, c.req.valid("query"))),
  )
  .get("/documents/owners", (c) => c.json(documents(c).owners(ctxOf(c), c.var.tripId)))

  .get("/documents/inbox", async (c) => c.json(await documents(c).inbox(ctxOf(c), c.var.tripId)))
  .put("/documents/dismissed/:paperlessId", Dismissed, (c) => {
    documents(c).dismiss(ctxOf(c), c.var.tripId, c.req.valid("param").paperlessId);
    return c.body(null, 204);
  })
  .delete("/documents/dismissed/:paperlessId", Dismissed, (c) => {
    documents(c).undismiss(ctxOf(c), c.var.tripId, c.req.valid("param").paperlessId);
    return c.body(null, 204);
  })

  /** Also looks how far Paperless is: the app asks again while something is being read. */
  .get("/documents/uploads", async (c) => c.json(await documents(c).checkUploads(c.var.tripId)))
  .post(
    "/documents/uploads",
    (c, next) => {
      const max = c.var.config.PAPERLESS_MAX_MB;
      return bodyLimit({
        // Some room for the other fields.
        maxSize: max * 1024 * 1024 + 16_384,
        onError: () => c.json({ error: `The file is too large: at most ${max} MB` }, 413),
      })(c, next);
    },
    zValidator(
      "form",
      DocumentOwnerRef.extend({
        title: z.string().trim().min(1).max(128),
        file: z.instanceof(File).refine((f) => f.size > 0, "The file is empty"),
      }),
    ),
    async (c) => {
      const { file, title, ...owner } = c.req.valid("form");
      return c.json(await documents(c).upload(ctxOf(c), c.var.tripId, owner, file, title), 201);
    },
  )
  .delete("/documents/uploads/:id", (c) => {
    documents(c).forgetUpload(c.var.tripId, c.req.param("id"));
    return c.body(null, 204);
  })

  .get("/documents/:id/file", async (c) => {
    const file = await documents(c).file(c.var.tripId, c.req.param("id"));
    return new Response(file.body, { headers: fileHeaders(file) });
  })
  .delete("/documents/:id", (c) => {
    documents(c).remove(ctxOf(c), c.var.tripId, c.req.param("id"));
    return c.body(null, 204);
  })
  .post("/documents/:id/restore", (c) => {
    documents(c).restore(ctxOf(c), c.var.tripId, c.req.param("id"));
    return c.body(null, 204);
  });
