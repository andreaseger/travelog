import { expect, test, type Page } from "@playwright/test";

// Connecting an MCP client such as Claude: the provider sends the browser to /oauth/consent, which
// signs in first when needed, then grants what the user picks and returns to the client with a code.

const REDIRECT = "https://claude.ai/api/mcp/auth_callback";

async function authorizeUrl(page: Page, baseURL: string | undefined) {
  const reg = await page.request.post("/api/auth/oauth2/register", {
    data: { client_name: "Claude", redirect_uris: [REDIRECT], token_endpoint_auth_method: "none" },
  });
  expect(reg.ok()).toBe(true);
  const { client_id } = await reg.json();
  const query = new URLSearchParams({
    response_type: "code",
    client_id,
    redirect_uri: REDIRECT,
    scope: "offline_access trips:read trips:write trips:delete",
    state: "s1",
    code_challenge: "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
    code_challenge_method: "S256",
    resource: `${baseURL}/mcp`,
  });
  return `/api/auth/oauth2/authorize?${query}`;
}

test("connect Claude: consent with read and write, deleting off, then back to Claude with a code", async ({
  page,
  baseURL,
}) => {
  // Claude registers itself before anyone signs in.
  const authorize = await authorizeUrl(page, baseURL);
  await page.request.post("/api/test/login", {
    data: { email: `ana-oauth-${test.info().project.name}@example.com`, name: "Ana" },
  });
  // Stand in for claude.ai: just show where the browser was sent.
  await page.route("https://claude.ai/**", (route) => route.fulfill({ status: 200, body: "back at Claude" }));

  await page.goto(authorize);
  await expect(page.getByRole("heading", { name: "Connect Claude" })).toBeVisible();
  // Anyone can name an app "Claude": where it sends you back is shown next to the name.
  await expect(page.getByText("Claude at claude.ai wants to use your Trips")).toBeVisible();
  await expect(page.getByLabel(/Read and change/)).toBeChecked();
  await expect(page.getByLabel(/Also allow deleting/)).not.toBeChecked();
  await page.getByRole("button", { name: "Allow" }).click();

  await expect(page.getByText("back at Claude")).toBeVisible();
  const back = new URL(page.url());
  expect(`${back.origin}${back.pathname}`).toBe(REDIRECT);
  expect(back.searchParams.get("code")).toBeTruthy();
  expect(back.searchParams.get("state")).toBe("s1");
});

test("signed out, the consent page sends you to sign in first", async ({ page, baseURL }) => {
  await page.goto(await authorizeUrl(page, baseURL));
  await expect(page).toHaveURL(/\/login\?redirect=%2Foauth%2Fconsent/);
  await expect(page.getByRole("heading", { name: "Travelog" })).toBeVisible();
});
