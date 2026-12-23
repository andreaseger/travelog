import { expect, spyOn, test } from "bun:test";
import { createAppReleases } from "../src/integrations/app-releases.ts";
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
    if (input === `${API}?per_page=100`) return Response.json(releases);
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
    { url: `${API}?per_page=100`, token: "Bearer secret" },
    { url: `${API}/assets/3`, token: "Bearer secret" },
    { url: SIGNED, token: null },
  ]);
});

test("only for who is signed in, and no update without a token", async () => {
  const { app, call } = makeApp();
  expect((await app.request("/api/android/latest")).status).toBe(401);
  expect((await app.request("/api/android/apk")).status).toBe(401);
  expect((await call("ana", "GET", "/android/latest")).body).toEqual({ latest: null });
  expect((await call("ana", "GET", "/android/apk")).status).toBe(404);
});

test("GitHub in trouble is no error for the app, and is left alone for a while", async () => {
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
    expect(await Promise.all([update.newest(), update.newest()])).toEqual([null, null]);
    expect(await update.newest()).toBeNull();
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
