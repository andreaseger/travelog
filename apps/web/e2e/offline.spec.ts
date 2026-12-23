import { expect, test, type Page } from "@playwright/test";
import { signInWithDemoTrip } from "./fixtures.ts";

// The installed app offline: the service worker serves the app shell, the Trip comes from the
// offline copy in IndexedDB, and writes made offline wait in a queue until the server is back.

const phoneOnly = (name: string) => test.skip(name !== "phone", "phone screen");

/** The service worker is active, so a reload without a network is served from its cache. */
async function serviceWorkerReady(page: Page) {
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
}

const inboxItem = (page: Page, name: string) =>
  page.getByRole("list", { name: "Inbox items" }).getByRole("button", { name });

type OfflineCopy = {
  clientState: {
    queries: { queryKey: string[]; state: { data: unknown } }[];
    mutations: { mutationKey: string[] }[];
  };
};

/** The offline copy in IndexedDB, which is written shortly after each change. */
async function offlineCopy(page: Page): Promise<OfflineCopy | undefined> {
  const text = await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const open = indexedDB.open("keyval-store");
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    const value = await new Promise<unknown>((resolve) => {
      const get = db.transaction("keyval").objectStore("keyval").get("travelog-offline");
      get.onsuccess = () => resolve(get.result);
      get.onerror = () => resolve(undefined);
    });
    db.close();
    return typeof value === "string" ? value : undefined;
  });
  return text ? (JSON.parse(text) as OfflineCopy) : undefined;
}

const cached = (copy: OfflineCopy | undefined, ...key: string[]) =>
  copy?.clientState.queries.find((q) => key.every((part, i) => q.queryKey[i] === part))?.state.data;

type DayPlan = { items: { entry?: { status: string; idea?: { name: string } | null } }[] };
const statusOf = (plan: DayPlan | undefined, name: string) =>
  plan?.items.find((i) => i.entry?.idea?.name === name)?.entry?.status;

const syncPill = (page: Page) =>
  page.getByRole("status").filter({ hasText: /Synced|Saving|waiting|Offline|not saved/ });

test("a Trip opened once still shows after a reload without a network", async ({ page, context }, info) => {
  const { tripId } = await signInWithDemoTrip(page);
  await page.goto(`/trips/${tripId}`);
  const shown = info.project.name === "phone" ? "Shinsekai kushikatsu" : "Osaka";
  await expect(page.getByText(shown).first()).toBeVisible();
  await expect(syncPill(page)).toContainText("Synced");
  await serviceWorkerReady(page);
  await expect.poll(async () => !!cached(await offlineCopy(page), "trip", tripId, "overview")).toBe(true);

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByText(shown).first()).toBeVisible();
  await expect(syncPill(page)).toContainText(/Offline · synced \d{2}:\d{2}/);

  // The refreshes that failed must not empty the copy: it is still there the next time, and the next.
  for (let i = 0; i < 2; i++) {
    // Longer than it takes to save.
    await page.waitForTimeout(1000);
    expect(cached(await offlineCopy(page), "trip", tripId, "overview")).toBeTruthy();
    await page.reload();
    await expect(page.getByText(shown).first()).toBeVisible();
  }
});

test("someone else signing in on this device doesn't see the Trip kept here", async ({ page, context }) => {
  const { tripId } = await signInWithDemoTrip(page);
  await page.goto(`/trips/${tripId}/route`);
  await expect(syncPill(page)).toContainText("Synced");
  await expect.poll(async () => !!cached(await offlineCopy(page), "trip", tripId, "overview")).toBe(true);

  // The session ends without signing out.
  await context.clearCookies();
  await page.request.post("/api/test/login", { data: { email: `bo-${crypto.randomUUID()}@example.com` } });
  await page.goto(`/trips/${tripId}/route`);
  await expect(page.getByText("This isn't here")).toBeVisible();
  await expect(page.getByRole("heading", { name: /Osaka/ })).toHaveCount(0);
  await expect.poll(async () => cached(await offlineCopy(page), "trip", tripId, "overview")).toBeUndefined();
});

test("a Trip deleted elsewhere leaves this device, too", async ({ page }) => {
  const { tripId } = await signInWithDemoTrip(page);
  await page.goto(`/trips/${tripId}/route`);
  await expect(syncPill(page)).toContainText("Synced");
  await expect.poll(async () => !!cached(await offlineCopy(page), "trip", tripId, "overview")).toBe(true);
  expect((await page.request.delete(`/api/trips/${tripId}`)).ok()).toBe(true);
  await page.reload();
  await expect(page.getByText("This isn't here")).toBeVisible();
  await expect.poll(async () => cached(await offlineCopy(page), "trip", tripId, "overview")).toBeUndefined();
});

test("offline, a day that was never loaded says so rather than that it isn't in the Trip", async ({
  page,
  context,
}) => {
  const { tripId, startDate } = await signInWithDemoTrip(page);
  await page.goto(`/trips/${tripId}`);
  await expect(syncPill(page)).toContainText("Synced");
  await serviceWorkerReady(page);
  await expect.poll(async () => !!cached(await offlineCopy(page), "trip", tripId, "overview")).toBe(true);

  // Day 2 is far from today, so opening the Trip didn't keep it for offline use.
  const day2 = new Date(Date.parse(`${startDate}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  await context.setOffline(true);
  await page.goto(`/trips/${tripId}/days/${day2}`);
  await expect(page.getByText("This day wasn't saved for offline use")).toBeVisible();
  await expect(page.getByText("It loads when you're back online.")).toBeVisible();
  await expect(page.getByText("This day is not part of the Trip")).toHaveCount(0);
});

test("after signing out, the Trip is no longer available offline", async ({ page, context }, info) => {
  const { tripId } = await signInWithDemoTrip(page);
  await page.goto(`/trips/${tripId}`);
  await expect(syncPill(page)).toContainText("Synced");
  await serviceWorkerReady(page);
  await expect.poll(async () => !!cached(await offlineCopy(page), "trip", tripId, "overview")).toBe(true);

  // The phone signs out from its More tab, the desktop from the sign-in page.
  await page.goto(info.project.name === "phone" ? `/trips/${tripId}/more` : "/login");
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("button", { name: "Send me a link" })).toBeVisible();
  expect(cached(await offlineCopy(page), "trip", tripId, "overview")).toBeUndefined();
  expect(await page.evaluate(() => localStorage.getItem("travelog:lastTrip"))).toBeNull();

  await context.setOffline(true);
  await page.goto(`/trips/${tripId}`);
  await expect(page.getByText("This wasn't saved for offline use")).toBeVisible();
});

test("an Inbox item saved offline is sent once when back online", async ({ page, context }) => {
  const { tripId } = await signInWithDemoTrip(page);
  await page.goto(`/trips/${tripId}/inbox`);
  await expect(syncPill(page)).toContainText("Synced");

  await context.setOffline(true);
  await expect(syncPill(page)).toContainText("Offline");
  const link = `https://example.com/ramen-${crypto.randomUUID()}`;
  await page.getByLabel("Paste a link or write a note").fill(link);
  await page.getByRole("button", { name: "Save to the Inbox" }).click();
  await expect(inboxItem(page, link)).toBeVisible();
  await expect(syncPill(page)).toContainText("Offline · 1 waiting");

  // The first attempt reaches the server but its answer is lost: the retry carries the same
  // Idempotency-Key, so the server answers again without saving a second item.
  let lost = false;
  await page.route(`**/api/trips/${tripId}/inbox`, async (route) => {
    if (route.request().method() !== "POST" || lost) return route.continue();
    lost = true;
    await route.fetch();
    await route.abort("internetdisconnected");
  });
  await context.setOffline(false);
  await expect(syncPill(page)).toContainText("Synced");
  expect(lost).toBe(true);

  const items = (await (await page.request.get(`/api/trips/${tripId}/inbox`)).json()) as { url: string }[];
  expect(items.filter((i) => i.url === link)).toHaveLength(1);
});

test("a write refused because the session ended is sent after signing in again", async ({
  page,
  context,
}) => {
  const { tripId, email } = await signInWithDemoTrip(page);
  await page.goto(`/trips/${tripId}/inbox`);
  await expect(syncPill(page)).toContainText("Synced");

  await context.setOffline(true);
  const link = `https://example.com/udon-${crypto.randomUUID()}`;
  await page.getByLabel("Paste a link or write a note").fill(link);
  await page.getByRole("button", { name: "Save to the Inbox" }).click();
  await expect(syncPill(page)).toContainText("Offline · 1 waiting");

  // The session ends while offline: the write gets 401 when it is sent, and stays queued.
  await context.clearCookies();
  await context.setOffline(false);
  const signIn = page.getByRole("button", { name: "Sign in again to send 1 change" });
  await expect(signIn).toBeVisible();
  await expect(inboxItem(page, link)).toBeVisible();

  await signIn.click();
  await expect(page).toHaveURL(/\/login\?redirect=/);
  const login = await page.request.post("/api/test/login", { data: { email } });
  expect(login.ok()).toBe(true);
  await page.reload();
  await expect(page.getByRole("heading", { name: "You're signed in" })).toBeVisible();
  await expect
    .poll(async () => {
      const items = (await (await page.request.get(`/api/trips/${tripId}/inbox`)).json()) as {
        url: string;
      }[];
      return items.filter((i) => i.url === link).length;
    })
    .toBe(1);
});

test("a write queued in a tab that was closed is sent by another open tab, once", async ({
  page,
  context,
}) => {
  const { tripId } = await signInWithDemoTrip(page);
  const inbox = `/trips/${tripId}/inbox`;
  await page.goto(inbox);
  await expect(syncPill(page)).toContainText("Synced");
  const other = await context.newPage();
  await other.goto(inbox);
  await expect(syncPill(other)).toContainText("Synced");
  await serviceWorkerReady(other);

  await context.setOffline(true);
  const link = `https://example.com/soba-${crypto.randomUUID()}`;
  await page.getByLabel("Paste a link or write a note").fill(link);
  await page.getByRole("button", { name: "Save to the Inbox" }).click();
  await expect(syncPill(page)).toContainText("Offline · 1 waiting");
  // The other tab keeps saving its own state, which doesn't have the write.
  await other.goto(`/trips/${tripId}/route`);
  await page.close();

  await expect(syncPill(other)).toContainText("Offline · 1 waiting");
  await context.setOffline(false);
  await expect(syncPill(other)).toContainText("Synced");
  const count = async () => {
    const items = (await (await other.request.get(`/api/trips/${tripId}/inbox`)).json()) as { url: string }[];
    return items.filter((i) => i.url === link).length;
  };
  expect(await count()).toBe(1);
  // Sent, it is gone from the offline copy: a reload doesn't send it again.
  await other.reload();
  await expect(syncPill(other)).toContainText("Synced");
  expect(await count()).toBe(1);
});

test("sharing a link to the app saves it to the Inbox", async ({ page }) => {
  const { tripId } = await signInWithDemoTrip(page);
  const link = `https://maps.app.goo.gl/${crypto.randomUUID()}`;
  await page.goto(
    `/share-target?${new URLSearchParams({ title: "Ramen", text: `Great ramen ${link}` }).toString()}`,
  );
  await expect(page.getByText("Saved to the Inbox")).toBeVisible();
  await expect(page).toHaveURL(/\/share-target$/);

  await page.getByRole("button", { name: "Open Inbox" }).click();
  await expect(page).toHaveURL(`/trips/${tripId}/inbox`);
  await inboxItem(page, "Ramen").click();
  await expect(page.getByRole("link", { name: "Open the link" })).toHaveAttribute("href", link);
  const items = (await (await page.request.get(`/api/trips/${tripId}/inbox`)).json()) as {
    url: string;
    title: string;
    text: string;
    destinationHintId: string | null;
  }[];
  const item = items.find((i) => i.url === link);
  expect(item).toMatchObject({ title: "Ramen", text: "Great ramen" });
  // Today is in Osaka: the item is hinted there.
  expect(item?.destinationHintId).toBeTruthy();
});

test("phone: Next up marked done offline stays done after a reload, then syncs", async ({
  page,
  context,
}, info) => {
  phoneOnly(info.project.name);
  const { tripId, today } = await signInWithDemoTrip(page);
  await page.goto(`/trips/${tripId}/today`);
  const nextUp = page.getByRole("article", { name: "Next up" });
  await expect(nextUp).toContainText("Shinsekai kushikatsu");
  await serviceWorkerReady(page);
  const dayCopy = async () => cached(await offlineCopy(page), "trip", tripId, "day", today) as DayPlan;
  await expect.poll(async () => statusOf(await dayCopy(), "Shinsekai kushikatsu")).toBe("planned");

  await context.setOffline(true);
  await nextUp.getByRole("checkbox", { name: "Shinsekai kushikatsu done" }).click();
  await expect(nextUp).toContainText("Teamwork okonomiyaki dinner");
  await expect(syncPill(page)).toContainText("Offline · 1 waiting");
  await expect.poll(async () => statusOf(await dayCopy(), "Shinsekai kushikatsu")).toBe("done");

  await page.reload();
  await expect(page.getByRole("article", { name: "Next up" })).toContainText("Teamwork okonomiyaki dinner");
  await expect(syncPill(page)).toContainText("Offline · 1 waiting");
  // The done row is marked "waiting" until the server has it.
  await page.getByText(/Earlier today/).click();
  const doneRow = page
    .getByRole("list", { name: /^Earlier today/ })
    .getByRole("listitem")
    .filter({ hasText: "Shinsekai kushikatsu" });
  await expect(doneRow).toContainText("waiting");

  await context.setOffline(false);
  await expect(syncPill(page)).toContainText("Synced");
  await expect(doneRow).not.toContainText("waiting");
  const plan = (await (await page.request.get(`/api/trips/${tripId}/days/${today}`)).json()) as DayPlan;
  expect(statusOf(plan, "Shinsekai kushikatsu")).toBe("done");
});
