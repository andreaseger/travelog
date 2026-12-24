import { expect, spyOn, test } from "bun:test";
import { createAppReleases } from "../src/integrations/app-releases.ts";
import { IntegrationError } from "../src/integrations/types.ts";
import { createAppUpdate } from "../src/services/app-update.ts";
import { makeApp } from "./helpers.ts";

const API = "https://api.github.com/repos/andreaseger/travelog/releases";
const SIGNED = "https://files.example.com/signed";

const release = (tag: string, id: number, more = {}) => ({
  tag_name: tag,
  draft: false,
  prerelease: false,
  assets: [{ id, name: `${tag}.apk`, state: "uploaded", size: 3, digest: `sha256:${id}` }],
  ...more,
});

/** GitHub with these releases; `seen` has every request with the token it came with. */
function gitHub(releases: unknown[]) {
  const seen: { url: string; token: string | null }[] = [];
  const fetchFn = (async (input: string, init?: RequestInit) => {
    seen.push({ url: input, token: new Headers(init?.headers).get("authorization") });
    const page = /\?per_page=100&page=(\d+)$/.exec(input)?.[1];
    if (page) return Response.json(releases.slice((Number(page) - 1) * 100, Number(page) * 100));
    if (input === SIGNED) return new Response("apk");
    if (input.startsWith(`${API}/assets/`))
      return new Response(null, { status: 302, headers: { location: SIGNED } });
    return new Response(null, { status: 404 });
  }) as unknown as typeof fetch;
  return { appReleases: createAppReleases("secret", "test", fetchFn), seen };
}

test("offers the newest release of the app, not the server's, and passes its APK on", async () => {
  const { appReleases, seen } = gitHub([
    release("v2027.1.0", 1),
    release("android-2026.9.12", 2),
    release("android-2026.12.10", 3),
    release("android-2026.12.9", 4),
    release("android-2027.1.0", 5, { draft: true }),
    release("android-2027.1.1", 6, { assets: [] }),
  ]);
  const { app, as, call } = makeApp({}, {}, { appReleases });
  expect((await call("ana", "GET", "/android/latest")).body).toEqual({
    latest: { version: "2026.12.10", size: 3, sha256: "3" },
  });
  const apk = await app.request("/api/android/apk", as("ana"));
  expect(apk.status).toBe(200);
  expect(await apk.text()).toBe("apk");
  // The list is asked for once, and the token stays with GitHub's API.
  expect(seen).toEqual([
    { url: `${API}?per_page=100&page=1`, token: "Bearer secret" },
    { url: `${API}/assets/3`, token: "Bearer secret" },
    { url: SIGNED, token: null },
  ]);
});

test("a download from the web app gets the newest release, never an older one than was shown", async () => {
  const warn = spyOn(console, "warn").mockImplementation(() => {});
  try {
    let now = 0;
    let asked = 0;
    let newest = "2026.12.9";
    let works = true;
    const update = createAppUpdate(
      {
        async newest() {
          asked++;
          if (!works) throw new Error("GitHub answered 500");
          return { version: newest, assetId: 1, size: 3, sha256: null };
        },
        download: async () => new Blob([]).stream(),
      },
      () => now,
    );
    await update.newest();
    newest = "2026.12.10";
    // The page still shows the old one, as the server knows it: too soon to ask, then asked again.
    expect(await update.newest("2026.12.9")).toMatchObject({ version: "2026.12.9" });
    expect(asked).toBe(1);
    now += 60_000;
    expect(await update.newest()).toMatchObject({ version: "2026.12.9" });
    expect(await update.newest("2026.12.9")).toMatchObject({ version: "2026.12.10" });
    expect(asked).toBe(2);
    // A page that is behind costs no further lookup; one that is ahead does, at once.
    await update.newest("2026.12.9");
    expect(asked).toBe(2);
    newest = "2026.12.11";
    expect(await update.newest("2026.12.11")).toMatchObject({ version: "2026.12.11" });
    // GitHub in trouble: what is known will do, unless it is older than what was shown.
    works = false;
    now += 60_000;
    expect(await update.newest("2026.12.11")).toMatchObject({ version: "2026.12.11" });
    expect(await update.newest("2026.12.12").catch((e) => e.status)).toBe(503);
    expect(asked).toBe(4);
  } finally {
    warn.mockRestore();
  }
});

test("the web app's download names the version it shows", async () => {
  const releases = [release("android-2026.12.2", 2)];
  const { appReleases } = gitHub(releases);
  const { app, as, call } = makeApp({}, {}, { appReleases });
  await call("ana", "GET", "/android/latest");
  releases.unshift(release("android-2026.12.3", 3));
  const nameOf = async (path: string) =>
    (await app.request(path, as("ana"))).headers.get("content-disposition");
  expect(await nameOf("/api/android/apk")).toContain("travelog-2026.12.2.apk");
  expect(await nameOf("/api/android/apk?version=2026.12.3")).toContain("travelog-2026.12.3.apk");
});

test("finds the app behind any number of the server's releases", async () => {
  const servers = Array.from({ length: 100 }, (_, i) => release(`v2027.1.${i}`, i));
  const { appReleases } = gitHub([...servers, release("android-2026.12.1", 200)]);
  expect(await appReleases.newest()).toMatchObject({ version: "2026.12.1" });
  expect(await gitHub(servers).appReleases.newest()).toBeNull();
});

test("only for who is signed in, and no update without a token", async () => {
  const { app, call } = makeApp();
  expect((await app.request("/api/android/latest")).status).toBe(401);
  expect((await app.request("/api/android/apk")).status).toBe(401);
  expect((await call("ana", "GET", "/android/latest")).body).toEqual({ latest: null });
  expect((await call("ana", "GET", "/android/apk")).status).toBe(404);
});

test("GitHub in trouble is not the same as no update, and is left alone for a while", async () => {
  const warn = spyOn(console, "warn").mockImplementation(() => {});
  try {
    let now = 0;
    let asked = 0;
    let works = false;
    const found = { version: "2026.12.1", assetId: 1, size: 3, sha256: null };
    const update = createAppUpdate(
      {
        async newest() {
          asked++;
          if (!works) throw new Error("GitHub answered 401");
          return found;
        },
        download: async () => new Blob([]).stream(),
      },
      () => now,
    );
    const both = await Promise.allSettled([update.newest(), update.newest()]);
    expect(both.map((r) => r.status)).toEqual(["rejected", "rejected"]);
    expect(await update.newest().catch((e) => e.status)).toBe(503);
    expect(asked).toBe(1);
    works = true;
    now += 5 * 60_000;
    expect(await update.newest()).toEqual(found);
    // What was found stays when GitHub fails later.
    works = false;
    now += 60 * 60_000;
    expect(await update.newest()).toEqual(found);
    expect(asked).toBe(3);
  } finally {
    warn.mockRestore();
  }
});

test("a release that is gone is looked for again, and none is offered once the token has expired", async () => {
  const warn = spyOn(console, "warn").mockImplementation(() => {});
  try {
    let id = 1;
    let expired = false;
    let now = 0;
    const update = createAppUpdate(
      {
        async newest() {
          if (expired) throw new IntegrationError("GitHub answered 401", 502, 401);
          return { version: "2026.12.1", assetId: id, size: 3, sha256: null };
        },
        async download(release) {
          if (release.assetId !== id) throw new IntegrationError("GitHub answered 404", 502, 404);
          return new Blob(["apk"]).stream();
        },
      },
      () => now,
    );
    const old = (await update.newest())!;
    id = 2;
    expect(await update.download(old).catch((e) => e.upstreamStatus)).toBe(404);
    expect(await update.newest()).toMatchObject({ assetId: 2 });
    expired = true;
    now += 60 * 60_000;
    expect(await update.newest().catch((e) => e.status)).toBe(503);
  } finally {
    warn.mockRestore();
  }
});
