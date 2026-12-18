import { expect, test } from "@playwright/test";

test("a signed-out visitor can ask for a sign-in link", async ({ page }) => {
  await page.goto("/login");
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Sign in with a passkey" })).toBeVisible();
  await page.getByLabel("Email").fill("visitor@example.com");
  await page.getByRole("button", { name: "Send sign-in link" }).click();
  await expect(page.getByRole("heading", { name: "Check your inbox" })).toBeVisible();
  await expect(page.getByText("visitor@example.com")).toBeVisible();
});

test("after signing in, /login says so and continues to the redirect", async ({ page }) => {
  const res = await page.request.post("/api/test/login", {
    data: { email: `ana-${test.info().project.name}@example.com`, name: "Ana" },
  });
  expect(res.ok()).toBe(true);
  await page.goto("/login?redirect=%2F");
  await expect(page.getByRole("heading", { name: "You're signed in" })).toBeVisible();
  await expect(page.getByText("Signed in as Ana")).toBeVisible();
  await page.getByRole("button", { name: "Not now" }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL("/");
  await expect(page.getByRole("heading", { name: "Trips" })).toBeVisible();
});

test("add a passkey after signing in, then sign in with it", async ({ page, context }) => {
  // This test is about the button. Without autofill the virtual authenticator would answer the email
  // field's passkey autofill on its own and sign in before the click; a person would have to pick it.
  await page.addInitScript(() => {
    PublicKeyCredential.isConditionalMediationAvailable = async () => false;
  });
  // A virtual authenticator that always answers, like a phone's screen lock.
  const cdp = await context.newCDPSession(page);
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

  await page.request.post("/api/test/login", {
    data: { email: `pia-${test.info().project.name}@example.com`, name: "Pia" },
  });
  await page.goto("/login");
  await page.getByRole("button", { name: "Add a passkey" }).click();
  await expect(page.getByText("Passkey added")).toBeVisible();

  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await page.getByRole("button", { name: "Sign in with a passkey" }).click();
  await expect(page.getByText("Signed in as Pia")).toBeVisible();
});
