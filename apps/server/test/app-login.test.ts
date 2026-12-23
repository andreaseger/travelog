import { expect, setSystemTime, test } from "bun:test";
import { createHash, randomBytes } from "node:crypto";
import { makeApp } from "./helpers.ts";
import { signIn } from "./oauth.ts";

const verifier = randomBytes(32).toString("base64url");
const challenge = createHash("sha256").update(verifier).digest("base64url");

function setup() {
  const t = makeApp({ E2E: "1" });
  const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
    t.app.request(`/api/auth/app/${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
    });
  /** As the page /login/app does it, in a browser that is signed in. */
  const code = async () => {
    const { cookie } = await signIn(t, "ana@example.com", "Ana");
    const res = await post("code", { challenge }, { cookie, origin: "http://localhost:3000" });
    expect(res.status).toBe(200);
    return ((await res.json()) as { code: string }).code;
  };
  return { ...t, post, code };
}

test("the app trades a code from the browser for a session of its own, once", async () => {
  const { app, post, code } = setup();
  const once = await code();
  const res = await post("session", { code: once, verifier });
  expect(res.status).toBe(200);
  expect(await res.json()).toMatchObject({ email: "ana@example.com", name: "Ana" });

  const cookie = res.headers.getSetCookie()[0]!.split(";")[0]!;
  const me = await app.request("/api/me", { headers: { cookie } });
  expect(await me.json()).toMatchObject({ kind: "user", email: "ana@example.com" });

  expect((await post("session", { code: once, verifier })).status).toBe(400);
});

test("a code is no use without the verifier, nor after two minutes", async () => {
  const { post, code } = setup();
  const caught = await code();
  const other = randomBytes(32).toString("base64url");
  const refused = await post("session", { code: caught, verifier: other });
  expect(refused.status).toBe(400);
  expect(await refused.json()).toMatchObject({ code: "INVALID_CODE" });
  // Trying uses it up.
  expect((await post("session", { code: caught, verifier })).status).toBe(400);

  const late = await code();
  setSystemTime(new Date(Date.now() + 3 * 60 * 1000));
  try {
    expect((await post("session", { code: late, verifier })).status).toBe(400);
  } finally {
    setSystemTime();
  }
});

test("only who is signed in gets a code", async () => {
  const { post } = setup();
  const res = await post("code", { challenge }, { origin: "http://localhost:3000" });
  expect(res.status).toBe(401);
});
