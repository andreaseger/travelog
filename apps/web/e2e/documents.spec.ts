import { expect, test, type Page } from "@playwright/test";
import { signInWithDemoTrip } from "./fixtures.ts";

// Documents with a made-up Paperless. Every test that searches it signs in as the one user who may,
// so each uses a booking reference of its own to tell its documents from the others'.

const PAPERLESS_USER = "paperless@example.com";
/** The smallest PNG there is. */
const PHOTO = {
  name: "way-in.png",
  mimeType: "image/png",
  buffer: Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
    "base64",
  ),
};

/** The demo Trip with a booking reference nobody else has on its Stay in Osaka. */
async function demoTrip(page: Page, email?: string) {
  const { tripId } = await signInWithDemoTrip(page, "Ana", email);
  const trip = await (await page.request.get(`/api/trips/${tripId}`)).json();
  const stop = trip.stops[2];
  const bookingRef = `E2E${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
  const patched = await page.request.patch(`/api/trips/${tripId}/stays/${stop.stays[0].id}`, {
    data: { bookingRef },
  });
  expect(patched.ok()).toBe(true);
  return { tripId, bookingRef, stayPath: `/trips/${tripId}/route?stop=${stop.id}&stay=${stop.stays[0].id}` };
}

const addToPaperless = (page: Page, document: { title: string; text: string; pages?: number }) =>
  page.request.post("/api/test/paperless", { data: document });

const documentsOf = (page: Page, name: string) => page.getByRole("region", { name: `Documents of ${name}` });

test("a document found in Paperless is linked to a Stay, read, and taken away again", async ({ page }) => {
  const { stayPath, bookingRef } = await demoTrip(page, PAPERLESS_USER);
  const title = `Confirmation ${bookingRef}`;
  await addToPaperless(page, { title, text: `Reference ${bookingRef}`, pages: 2 });
  await page.goto(stayPath);
  const documents = documentsOf(page, "Namba Lantern Inn");

  await documents.getByRole("button", { name: "Add a Document" }).click();
  await expect(documents.getByText("May belong here")).toBeVisible();
  await expect(documents.getByText(`Contains ${bookingRef}`)).toBeVisible();
  await documents.getByLabel("Search Paperless").fill(bookingRef);
  await expect(documents.getByText("Found in Paperless")).toBeVisible();
  await documents.getByRole("button", { name: `Link ${title}` }).click();
  await documents.getByRole("button", { name: "Close", exact: true }).click();

  await documents.getByRole("button", { name: title, exact: true }).click();
  await expect(page.getByRole("img", { name: `${title}, page 1 of 2` })).toBeVisible();
  await page.getByRole("button", { name: "Larger" }).click();
  await page.getByRole("button", { name: "Close the Document" }).click();
  await expect(page.getByRole("img", { name: /page 1 of 2/ })).toHaveCount(0);

  await documents.getByRole("button", { name: `Actions for ${title}` }).click();
  await page.getByRole("menuitem", { name: "Remove from this Stay" }).click();
  await expect(documents.getByRole("button", { name: title, exact: true })).toHaveCount(0);
  // The message about linking it has an Undo too, and may still be there.
  await expect(page.getByText("Removed here, still in Paperless")).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).last().click();
  await expect(documents.getByRole("button", { name: title, exact: true })).toBeVisible();
});

test("a new document in Paperless waits in the Inbox with where it belongs", async ({ page }) => {
  const { tripId, stayPath, bookingRef } = await demoTrip(page, PAPERLESS_USER);
  const title = `Invoice ${bookingRef}`;
  await addToPaperless(page, { title, text: `Booking ${bookingRef}` });
  await page.goto(`/trips/${tripId}/inbox`);
  const news = page.getByRole("region", { name: "New in Paperless" });
  const item = news.getByRole("listitem").filter({ hasText: title });
  await expect(item).toContainText("The booking reference matches");

  await item.getByRole("button", { name: "Not for this Trip" }).click();
  await expect(item).toHaveCount(0);
  await page.getByRole("button", { name: "Undo" }).click();
  await item.getByRole("button", { name: "Link to Namba Lantern Inn" }).click();
  await expect(item).toHaveCount(0);

  await page.goto(stayPath);
  await expect(
    documentsOf(page, "Namba Lantern Inn").getByRole("button", { name: title, exact: true }),
  ).toBeVisible();
});

test("phone: Show ticket on a Travel Day opens the Document of that Leg", async ({ page }, info) => {
  test.skip(info.project.name !== "phone", "phone screen");
  const { tripId, bookingRef } = await demoTrip(page, PAPERLESS_USER);
  const trip = await (await page.request.get(`/api/trips/${tripId}`)).json();
  // The flight out: its day is outside every Stop.
  const out = trip.legs.find((leg: { fromStopId: string | null }) => !leg.fromStopId);
  const title = `Boarding pass ${bookingRef}`;
  const { id } = await (await addToPaperless(page, { title, text: bookingRef })).json();
  const linked = await page.request.post(`/api/trips/${tripId}/documents`, {
    data: { ownerType: "legOption", ownerId: out.selected.id, paperlessId: id },
  });
  expect(linked.status()).toBe(201);
  await page.goto(`/trips/${tripId}/days/${out.selected.segments[0].departDate}`);
  await page
    .getByRole("button", { name: /KE 9934/ })
    .first()
    .click();
  await page.getByRole("button", { name: "Show ticket" }).click();
  await expect(page.getByRole("img", { name: `${title}, page 1 of 1` })).toBeVisible();
});

test("anyone in the Trip uploads a file; the phone keeps it until signing out", async ({
  page,
  context,
}, info) => {
  const { tripId, stayPath } = await demoTrip(page);
  await page.goto(stayPath);
  const documents = documentsOf(page, "Namba Lantern Inn");
  // Only the user whose Paperless it is may search it.
  await expect(documents.getByRole("button", { name: "Upload a Document" })).toBeVisible();
  await expect(documents.getByRole("button", { name: "Add a Document" })).toHaveCount(0);

  await documents.locator("input[type=file]").setInputFiles(PHOTO);
  await expect(documents.getByText(/Sending it to Paperless|Paperless is reading it/)).toBeVisible();
  const row = documents.getByRole("button", { name: "way-in", exact: true });
  await expect(row).toBeVisible();
  if (info.project.name !== "phone") {
    await row.click();
    await expect(page.getByRole("img", { name: "way-in" })).toBeVisible();
    return;
  }

  await expect(documents.getByRole("img", { name: "Kept on this phone" })).toBeVisible();
  await context.setOffline(true);
  await row.click();
  await expect(page.getByRole("img", { name: "way-in" })).toBeVisible();
  await page.getByRole("button", { name: "Close the Document" }).click();
  await context.setOffline(false);

  await page.goto(`/trips/${tripId}/more`);
  const kept = () => page.evaluate(() => caches.has("travelog-documents"));
  expect(await kept()).toBe(true);
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.waitForURL("**/login");
  expect(await kept()).toBe(false);
});
