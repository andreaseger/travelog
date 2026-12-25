import { expect, test } from "bun:test";
import { makeApp } from "./helpers.ts";
import { OWNER, routeFixture } from "./route-fixture.ts";

const ORIGIN = "http://localhost:3000";

async function requestLink(t: ReturnType<typeof makeApp>, email: string) {
  return t.app.request("/api/auth/sign-in/magic-link", {
    method: "POST",
    headers: { "content-type": "application/json", origin: ORIGIN },
    body: JSON.stringify({ email, callbackURL: "/" }),
  });
}

/** Signs in through the emailed magic link; returns the session cookie. */
async function signInByMail(t: ReturnType<typeof makeApp>, email: string) {
  expect((await requestLink(t, email)).status).toBe(200);
  const link = t.outbox.at(-1)!.text.match(/https?:\/\/\S+/)![0];
  const opened = await t.app.request(link.replace(ORIGIN, ""));
  return opened.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ");
}

test("invite → sign-in → Co-editor: the invited email becomes a member and can edit", async () => {
  // ALLOWED_EMAILS doesn't list the invitee: the invite alone lets them in.
  const t = makeApp({ ALLOWED_EMAILS: "owner@example.com" });
  const trip = (
    await t.call(OWNER, "POST", "/trips", { name: "Japan", startDate: "2027-04-01", endDate: "2027-04-03" })
  ).body;
  const base = `/trips/${trip.id}`;
  expect((await requestLink(t, "carol@example.com")).status).toBe(403);

  const invite = await t.call(OWNER, "POST", `${base}/sharing/members`, { email: "Carol@Example.com" });
  expect(invite).toMatchObject({ status: 201, body: { status: "invited", email: "carol@example.com" } });
  expect((await t.call(OWNER, "GET", `${base}/sharing`)).body.invites).toMatchObject([
    { email: "carol@example.com" },
  ]);

  const cookie = await signInByMail(t, "carol@example.com");
  const trips = await t.app.request("/api/trips", { headers: { cookie } });
  expect(await trips.json()).toMatchObject([{ id: trip.id, role: "coeditor" }]);
  const edit = await t.app.request(`/api${base}`, {
    method: "PATCH",
    headers: { cookie, "content-type": "application/json", origin: ORIGIN },
    body: JSON.stringify({ notes: "JR pass?" }),
  });
  expect(edit.status).toBe(200);

  const sharing = (await t.call(OWNER, "GET", `${base}/sharing`)).body;
  expect(sharing.invites).toEqual([]);
  expect(sharing.members.map((m: any) => [m.email ?? m.userId, m.role])).toEqual([
    [OWNER, "owner"],
    ["carol@example.com", "coeditor"],
  ]);

  // Removed, and not on ALLOWED_EMAILS: their session stops working and they can't sign in again.
  const carol = sharing.members.find((m: any) => m.role === "coeditor");
  expect((await t.call(OWNER, "DELETE", `${base}/sharing/members/${carol.userId}`)).status).toBe(204);
  expect((await t.app.request("/api/trips", { headers: { cookie } })).status).toBe(401);
  expect((await requestLink(t, "carol@example.com")).status).toBe(403);
});

test("a withdrawn invite no longer lets them in", async () => {
  const t = makeApp({ ALLOWED_EMAILS: "owner@example.com" });
  const dates = { startDate: "2027-04-01", endDate: "2027-04-03" };
  const { id } = (await t.call(OWNER, "POST", "/trips", { name: "Japan", ...dates })).body;
  await t.call(OWNER, "POST", `/trips/${id}/sharing/members`, { email: "kim@example.com" });
  const invites = async () => (await t.call(OWNER, "GET", `/trips/${id}/sharing`)).body.invites;
  const [invite] = await invites();
  expect((await t.call(OWNER, "DELETE", `/trips/${id}/sharing/invites/${invite.id}`)).status).toBe(204);
  expect(await invites()).toEqual([]);
  expect((await requestLink(t, "kim@example.com")).status).toBe(403);
});

test("inviting someone who already has an account makes them a Co-editor at once", async () => {
  const t = makeApp();
  await signInByMail(t, "dan@example.com");
  const trip = (
    await t.call(OWNER, "POST", "/trips", { name: "Japan", startDate: "2027-04-01", endDate: "2027-04-03" })
  ).body;
  const res = await t.call(OWNER, "POST", `/trips/${trip.id}/sharing/members`, { email: "dan@example.com" });
  expect(res.body.status).toBe("member");
  expect((await t.call(res.body.userId, "GET", "/trips")).body).toMatchObject([
    { id: trip.id, role: "coeditor" },
  ]);
});

test("only the Owner, in person, manages access", async () => {
  const t = makeApp({}, { claude: { kind: "agent", name: "Claude" } });
  const trip = (
    await t.call(OWNER, "POST", "/trips", { name: "Japan", startDate: "2027-04-01", endDate: "2027-04-03" })
  ).body;
  const base = `/trips/${trip.id}`;
  await t.call(OWNER, "POST", `${base}/sharing/members`, { email: "carol@example.com" });
  t.db.$client.run("INSERT INTO trip_member (trip_id, user_id, role) VALUES (?, 'ed', 'coeditor')", [
    trip.id,
  ]);
  expect((await t.call("ed", "GET", `${base}/sharing`)).status).toBe(403);
  expect((await t.call("ed", "POST", `${base}/sharing/link`)).status).toBe(403);
  expect((await t.call("ed", "POST", `${base}/sharing/members`, { email: "x@example.com" })).status).toBe(
    403,
  );
  // An agent acting for the Owner can't either.
  t.db.$client.run("UPDATE trip_member SET user_id = 'claude' WHERE user_id = ?", [OWNER]);
  expect((await t.call("claude", "POST", `${base}/sharing/link`)).status).toBe(403);
});

test("Co-editors never see the Trip's secret tokens, and a removed one's calendar feed stops working", async () => {
  const t = makeApp();
  const trip = (
    await t.call(OWNER, "POST", "/trips", { name: "Japan", startDate: "2027-04-01", endDate: "2027-04-03" })
  ).body;
  const base = `/trips/${trip.id}`;
  expect(trip).not.toHaveProperty("icsToken");
  await t.call(OWNER, "POST", `${base}/sharing/link`);
  t.db.$client.run("INSERT INTO trip_member (trip_id, user_id, role) VALUES (?, 'ed', 'coeditor')", [
    trip.id,
  ]);

  const patched = await t.call("ed", "PATCH", base, { notes: "JR pass?" });
  expect(patched.status).toBe(200);
  expect(patched.body).not.toHaveProperty("shareToken");
  expect(patched.body).not.toHaveProperty("icsToken");
  const { shareToken, icsUrl } = (await t.call(OWNER, "GET", `${base}/sharing`)).body;
  const icsToken = new URL(icsUrl).pathname.slice("/ics/".length, -".ics".length);
  const history = JSON.stringify((await t.call("ed", "GET", `${base}/changes`)).body);
  expect(history).not.toContain(icsToken);
  expect(history).not.toContain(shareToken);

  // Say ed copied the feed URL anyway: removing ed gives the feed a new one.
  expect((await t.app.request(new URL(icsUrl).pathname)).status).toBe(200);
  expect((await t.call(OWNER, "DELETE", `${base}/sharing/members/ed`)).status).toBe(204);
  expect((await t.app.request(new URL(icsUrl).pathname)).status).toBe(404);
});

test("the Share link shows route, dates and Day Plans without private details, and 404s once revoked", async () => {
  const f = await routeFixture();
  const { call, base, seoulHotel, ktx, ktxLeg } = f;
  // Private details everywhere: prices, booking refs, seats, coach, platform, notes, addresses.
  await call(OWNER, "PATCH", base, { notes: "PRIVATE-TRIP-NOTE", localNames: ["ko"] });
  await call(OWNER, "PATCH", `${base}/stays/${seoulHotel.id}`, {
    price: 480000,
    currency: "KRW",
    bookingRef: "HOTEL-REF-1",
    address: "Room 1204, 12 Myeongdong-gil",
    notes: "Room 1204",
  });
  const segment = (await call(OWNER, "GET", `${base}/legs/${ktxLeg.id}`)).body.options[0].segments[0];
  await call(OWNER, "PATCH", `${base}/segments/${segment.id}`, {
    seat: "12A",
    coach: "Car 4",
    platform: "Track 9",
    bookingRef: "KTX-REF-9",
    notes: "Ticket in wallet",
  });
  await call(OWNER, "PATCH", `${base}/leg-options/${ktx.id}`, {
    price: 59800,
    currency: "KRW",
    bookingStatus: "booked",
  });
  const idea = (
    await call(OWNER, "POST", `${base}/ideas`, {
      name: "Gyeongbokgung",
      localName: "경복궁",
      lat: 37.5796,
      lng: 126.977,
      notes: "IDEA-NOTE",
      links: ["https://example.com/private"],
    })
  ).body;
  await call(OWNER, "PATCH", `${base}/days/2027-04-02`, { title: "Palaces", notes: "PRIVATE" });
  await call(OWNER, "POST", `${base}/days/2027-04-02/entries`, {
    kind: "visit",
    ideaId: idea.id,
    price: 3000,
    currency: "KRW",
  });

  for (const name of ["Hwaseong Fortress", "Paldalmun Market"]) {
    const near = (await call(OWNER, "POST", `${base}/ideas`, { name, lat: 37.28, lng: 127.017 })).body;
    await call(OWNER, "POST", `${base}/days/2027-04-03/entries`, { kind: "visit", ideaId: near.id });
  }

  const link = (await call(OWNER, "POST", `${base}/sharing/link`)).body;
  expect(link.shareUrl).toBe(`http://localhost:3000/share/${link.shareToken}`);

  const overview = await f.app.request(`/api/share/${link.shareToken}`);
  expect(overview.status).toBe(200);
  const view = await overview.json();
  expect(view.trip).toMatchObject({ name: "Korea → Japan", startDate: "2027-04-01", endDate: "2027-04-10" });
  expect(view.stops.map((s: any) => s.nights)).toEqual([4, 2, 3]);
  expect(view.stops[0].stays[0]).toMatchObject({ name: "Hotel Myeongdong", lat: 37.5609 });
  const ktxRow = view.legs.find((l: any) => l.id === ktxLeg.id);
  expect(ktxRow.selected.segments[0]).toMatchObject({ number: "KTX 101", departTime: "13:00" });
  // The map draws booked Legs solid and planned ones dashed.
  expect(ktxRow.selected.bookingStatus).toBe("booked");
  expect(view.visits[0]).toMatchObject({ name: "Gyeongbokgung", localName: "경복궁", date: "2027-04-02" });
  expect(view.days).toHaveLength(10);
  expect(view.days.map((d: any) => d.outings).filter((o: any) => o.length)).toEqual([["Day trip · Suwon"]]);

  // A title says what the day is about, for them too.
  expect(view.days.map((d: any) => d.title).filter(Boolean)).toEqual(["Palaces"]);

  const travelDay = await (await f.app.request(`/api/share/${link.shareToken}/days/2027-04-05`)).json();
  expect(travelDay.items.map((i: any) => i.kind)).toEqual(["checkOut", "segment"]);
  const day2 = await (await f.app.request(`/api/share/${link.shareToken}/days/2027-04-02`)).json();
  expect(day2.title).toBe("Palaces");
  expect(day2.items.find((i: any) => i.kind === "visit").entry.idea.name).toBe("Gyeongbokgung");

  for (const body of [JSON.stringify(view), JSON.stringify(travelDay), JSON.stringify(day2)]) {
    for (const hidden of [
      "price",
      "currency",
      "bookingRef",
      "seat",
      "coach",
      "platform",
      "notes",
      "address",
      "links",
      "document",
      "shareToken",
      "icsToken",
      "PRIVATE",
      "REF",
      "Room 1204",
      "12A",
      "Track 9",
      "480000",
      "59800",
    ]) {
      expect(body).not.toContain(hidden);
    }
  }

  // Revoked: the link is dead; a new link has a new token.
  await call(OWNER, "DELETE", `${base}/sharing/link`);
  expect((await f.app.request(`/api/share/${link.shareToken}`)).status).toBe(404);
  expect((await f.app.request(`/api/share/${link.shareToken}/days/2027-04-02`)).status).toBe(404);
  const again = (await call(OWNER, "POST", `${base}/sharing/link`)).body;
  expect(again.shareToken).not.toBe(link.shareToken);
});
