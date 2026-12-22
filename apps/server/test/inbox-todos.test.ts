import { expect, test } from "bun:test";
import { makeApp } from "./helpers.ts";

async function trip() {
  const t = makeApp();
  const trip = (
    await t.call("alice", "POST", "/trips", { name: "T", startDate: "2027-04-01", endDate: "2027-05-20" })
  ).body;
  const base = `/trips/${trip.id}`;
  const osaka = (
    await t.call("alice", "POST", `${base}/destinations`, { name: "Osaka", timeZone: "Asia/Tokyo" })
  ).body;
  return { ...t, base, osaka };
}

test("an Inbox item becomes an Idea on its hinted Destination and is marked converted", async () => {
  const t = await trip();
  const item = (
    await t.call("alice", "POST", `${t.base}/inbox`, {
      url: "https://example.com/kuromon-market",
      title: "Kuromon Market",
      text: "Go early, before the tour groups",
      destinationHintId: t.osaka.id,
    })
  ).body;
  const converted = await t.call("alice", "POST", `${t.base}/inbox/${item.id}/convert`, { category: "food" });
  expect(converted.status).toBe(201);
  expect(converted.body.idea).toMatchObject({
    name: "Kuromon Market",
    destinationId: t.osaka.id,
    category: "food",
    notes: "Go early, before the tour groups",
    links: ["https://example.com/kuromon-market"],
  });
  expect(converted.body.item.convertedIdeaId).toBe(converted.body.idea.id);
  const board = (await t.call("alice", "GET", `${t.base}/ideas`)).body;
  expect(board.map((i: any) => i.name)).toEqual(["Kuromon Market"]);
  // Converting twice would duplicate the Idea.
  expect((await t.call("alice", "POST", `${t.base}/inbox/${item.id}/convert`, {})).status).toBe(409);
  // Without a hint it belongs to the Trip alone; with a location it needs no Destination either.
  const bare = (await t.call("alice", "POST", `${t.base}/inbox`, { text: "try sannakji" })).body;
  const loose = await t.call("alice", "POST", `${t.base}/inbox/${bare.id}/convert`, {});
  expect(loose.body.idea).toMatchObject({ name: "try sannakji", destinationId: null });
  const hint = { title: "Tempozan", destinationHintId: t.osaka.id };
  const wheel = (await t.call("alice", "POST", `${t.base}/inbox`, hint)).body;
  const spot = { lat: 34.656, lng: 135.431 };
  const located = await t.call("alice", "POST", `${t.base}/inbox/${wheel.id}/convert`, spot);
  expect(located.body.idea).toMatchObject({ ...spot, destinationId: null });
});

test("manual To-dos resolve relative due dates and can be ticked off", async () => {
  const t = await trip();
  const teamlab = (
    await t.call("alice", "POST", `${t.base}/todos`, {
      title: "Book teamLab",
      linkType: "destination",
      linkId: t.osaka.id,
      dueRelative: { days: 60, before: "day", day: 34 },
    })
  ).body;
  await t.call("alice", "POST", `${t.base}/todos`, {
    title: "Visa",
    dueRelative: { days: 14, before: "trip_start" },
  });
  let list = (await t.call("alice", "GET", `${t.base}/todos`)).body;
  expect(list.manual.map((m: any) => [m.title, m.due, m.done])).toEqual([
    ["Book teamLab", "2027-03-05", false],
    ["Visa", "2027-03-18", false],
  ]);
  // The due date follows the Trip when its start moves.
  await t.call("alice", "PATCH", t.base, { startDate: "2027-04-02" });
  await t.call("alice", "PATCH", `${t.base}/todos/${teamlab.id}`, { done: true });
  list = (await t.call("alice", "GET", `${t.base}/todos`)).body;
  expect(list.manual.map((m: any) => [m.due, m.done])).toEqual([
    ["2027-03-06", true],
    ["2027-03-19", false],
  ]);
  expect((await t.call("alice", "GET", t.base)).body.openManualTodos).toBe(1);
});
