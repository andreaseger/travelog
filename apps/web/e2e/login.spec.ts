import { createHash } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";

test("a signed-out visitor is sent to sign in, and can ask for a sign-in link", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/login\?redirect=/);
  await expect(page.getByRole("heading", { name: "Travelog" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Sign in with a passkey" })).toBeVisible();
  await page.getByLabel("Email").fill("visitor@example.com");
  await page.getByRole("button", { name: "Send me a link" }).click();
  await expect(page.getByRole("heading", { name: "Check your inbox" })).toBeVisible();
  await expect(page.getByText("visitor@example.com")).toBeVisible();
});

/** A virtual authenticator that always answers, like a phone's screen lock. */
async function withPasskeys(page: Page) {
  // These tests are about the button. Without autofill the virtual authenticator would answer the email
  // field's passkey autofill on its own and sign in before the click; a person would have to pick it.
  await page.addInitScript(() => {
    PublicKeyCredential.isConditionalMediationAvailable = async () => false;
  });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
}

test("the Android app signs in with a passkey", async ({ page, request }) => {
  await withPasskeys(page);
  await page.request.post("/api/test/login", {
    data: { email: "noa@example.com", name: "Noa" },
  });
  await page.goto("/login");
  await page.getByRole("button", { name: "Add a passkey" }).click();
  await expect(page.getByText("Passkey added")).toBeVisible();
  await expect(page.getByText("Signed in as Noa")).toBeVisible();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("button", { name: "Sign in with a passkey" })).toBeVisible();

  // What the app opens in the browser.
  const verifier = "v".repeat(43);
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  await page.goto(`/login/app?challenge=${challenge}`);
  await page.getByRole("button", { name: "Sign in with a passkey" }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "Sign in to the app" }).click();
  const back = await page.getByRole("link", { name: "Open the Travelog app" }).getAttribute("href");
  const code = new URL(back!).searchParams.get("code");
  // The app has none of the browser's cookies.
  const res = await request.post("/api/auth/app/session", { data: { code, verifier } });
  expect(await res.json()).toMatchObject({ name: "Noa" });
});
