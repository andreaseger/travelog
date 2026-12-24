import { Hono } from "hono";
import type { AppEnv } from "../app.ts";
import { DomainError } from "../services/core.ts";

/** Updates of the Android app itself (mounted at /android). Without GITHUB_TOKEN there never is one. */
export const androidRoutes = new Hono<AppEnv>()
  .get("/latest", async (c) => {
    const release = await c.var.appUpdate?.newest();
    return c.json({
      latest: release ? { version: release.version, size: release.size, sha256: release.sha256 } : null,
    });
  })
  .get("/apk", async (c) => {
    const { appUpdate } = c.var;
    // The web app names the version its button stands for; the Android app doesn't.
    const release = await appUpdate?.newest(c.req.query("version"));
    if (!appUpdate || !release) throw new DomainError("notFound", "There is no app to download");
    return c.body(await appUpdate.download(release), 200, {
      "content-type": "application/vnd.android.package-archive",
      "content-disposition": `attachment; filename="travelog-${release.version}.apk"`,
      "cache-control": "private, no-store",
    });
  });
