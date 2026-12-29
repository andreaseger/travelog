import { zValidator } from "@hono/zod-validator";
import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../app.ts";
import * as days from "../services/days.ts";
import { refreshDayRoutes } from "../services/hop-routes.ts";
import * as ideas from "../services/ideas.ts";
import { lookUpPlaces, placesOnDay } from "../services/place-hours.ts";
import {
  DateString,
  DayOrder,
  DaySettings,
  EntriesDayTrip,
  EntriesMove,
  EntriesRemove,
  EntryCreate,
  EntryMove,
  EntryPatch,
  IdeaCreate,
  IdeaPatch,
  InboxConvert,
  InboxCreate,
  InboxPatch,
  TodoCreate,
  TodoPatch,
  Undo,
} from "../services/inputs.ts";
import * as todos from "../services/todos.ts";
import { undoChanges } from "../services/undo.ts";
import { ctxOf } from "./middleware.ts";

const DateParam = zValidator("param", z.object({ date: DateString }));
/** How long a Day Plan response waits for travel times from Google before using estimates. */
const ROUTES_WAIT_MS = 1500;

/** Ideas, Day Plans, To-dos and the Inbox of one Trip (mounted at /trips/:tripId). */
export const planRoutes = new Hono<AppEnv>()
  // Those near the Trip's Stops and its own; ?scope=everywhere all there are, to start a route from.
  .get("/ideas", zValidator("query", z.object({ scope: z.literal("everywhere").optional() })), (c) =>
    c.json(
      ideas.listIdeas(ctxOf(c), c.var.tripId, { everywhere: c.req.valid("query").scope === "everywhere" }),
    ),
  )
  .get("/ideas/hidden", (c) => c.json(ideas.hiddenIdeas(ctxOf(c), c.var.tripId)))
  .post("/ideas", zValidator("json", IdeaCreate), (c) =>
    c.json(ideas.shownIdea(ctxOf(c), ideas.createIdea(ctxOf(c), c.var.tripId, c.req.valid("json"))), 201),
  )
  .patch("/ideas/:id", zValidator("json", IdeaPatch), (c) =>
    c.json(
      ideas.shownIdea(
        ctxOf(c),
        ideas.updateIdea(ctxOf(c), c.var.tripId, c.req.param("id"), c.req.valid("json")),
      ),
    ),
  )
  // With its Visits; the answer has the changes that undo it. PATCH with hidden: false shows it again.
  .post("/ideas/:id/hide", (c) => c.json(ideas.hideIdea(ctxOf(c), c.var.tripId, c.req.param("id"))))
  // ?takeBack=1 undoes adding it, instead of deleting or hiding it.
  .delete("/ideas/:id", zValidator("query", z.object({ takeBack: z.literal("1").optional() })), (c) => {
    const takeBack = c.req.valid("query").takeBack === "1";
    ideas.deleteIdea(ctxOf(c), c.var.tripId, c.req.param("id"), { takeBack });
    return c.body(null, 204);
  })

  // ?refresh=routes fetches missing or expired travel times first (waiting at most a moment), and looks
  // up places nobody opened yet for their opening hours, which are there the next time.
  .get(
    "/days/:date",
    DateParam,
    zValidator("query", z.object({ refresh: z.literal("routes").optional() })),
    async (c) => {
      const { date } = c.req.valid("param");
      if (c.req.valid("query").refresh) {
        void lookUpPlaces(c.var.db, c.var.integrations.places, placesOnDay(c.var.db, c.var.tripId, date));
        await refreshDayRoutes(ctxOf(c), c.var.integrations.routes, c.var.tripId, date, ROUTES_WAIT_MS);
      }
      return c.json(days.getDayPlan(ctxOf(c), c.var.tripId, date));
    },
  )
  .patch("/days/:date", DateParam, zValidator("json", DaySettings), (c) =>
    c.json(days.updateDaySettings(ctxOf(c), c.var.tripId, c.req.valid("param").date, c.req.valid("json"))),
  )
  .post("/days/:date/entries", DateParam, zValidator("json", EntryCreate), (c) =>
    c.json(days.addEntry(ctxOf(c), c.var.tripId, c.req.valid("param").date, c.req.valid("json")), 201),
  )
  // A new order makes new pairs of places: their travel times are fetched like ?refresh=routes.
  .put("/days/:date/order", DateParam, zValidator("json", DayOrder), async (c) => {
    const { date } = c.req.valid("param");
    const plan = days.reorderDay(ctxOf(c), c.var.tripId, date, c.req.valid("json").ids);
    if (!c.var.integrations.routes.length) return c.json(plan);
    await refreshDayRoutes(ctxOf(c), c.var.integrations.routes, c.var.tripId, date, ROUTES_WAIT_MS);
    return c.json(days.getDayPlan(ctxOf(c), c.var.tripId, date));
  })
  // Several at once, in one transaction; the answer has the changes that undo it.
  .post("/entries/remove", zValidator("json", EntriesRemove), (c) =>
    c.json(days.removeEntries(ctxOf(c), c.var.tripId, c.req.valid("json").ids)),
  )
  .post("/entries/move", zValidator("json", EntriesMove), (c) => {
    const { ids, date } = c.req.valid("json");
    return c.json(days.moveEntries(ctxOf(c), c.var.tripId, ids, date));
  })
  .post("/entries/day-trip", zValidator("json", EntriesDayTrip), (c) => {
    const { ids, fromDestinationId } = c.req.valid("json");
    return c.json(days.acceptDayTrip(ctxOf(c), c.var.tripId, ids, fromDestinationId));
  })
  .post("/undo", zValidator("json", Undo), (c) => {
    undoChanges(ctxOf(c), c.var.tripId, c.req.valid("json").changes);
    return c.body(null, 204);
  })

  .patch("/entries/:id", zValidator("json", EntryPatch), (c) =>
    c.json(days.updateEntry(ctxOf(c), c.var.tripId, c.req.param("id"), c.req.valid("json"))),
  )
  .post("/entries/:id/move", zValidator("json", EntryMove), (c) =>
    c.json(days.moveEntry(ctxOf(c), c.var.tripId, c.req.param("id"), c.req.valid("json").date)),
  )
  .delete("/entries/:id", (c) => {
    days.deleteEntry(ctxOf(c), c.var.tripId, c.req.param("id"));
    return c.body(null, 204);
  })

  .get("/todos", (c) => c.json(todos.listTodos(ctxOf(c), c.var.tripId)))
  .post("/todos", zValidator("json", TodoCreate), (c) =>
    c.json(todos.createTodo(ctxOf(c), c.var.tripId, c.req.valid("json")), 201),
  )
  .patch("/todos/:id", zValidator("json", TodoPatch), (c) =>
    c.json(todos.updateTodo(ctxOf(c), c.var.tripId, c.req.param("id"), c.req.valid("json"))),
  )
  .delete("/todos/:id", (c) => {
    todos.deleteTodo(ctxOf(c), c.var.tripId, c.req.param("id"));
    return c.body(null, 204);
  })

  .get("/inbox", (c) => c.json(todos.listInbox(ctxOf(c), c.var.tripId)))
  .post("/inbox", zValidator("json", InboxCreate), (c) =>
    c.json(todos.createInboxItem(ctxOf(c), c.var.tripId, c.req.valid("json")), 201),
  )
  .patch("/inbox/:id", zValidator("json", InboxPatch), (c) =>
    c.json(todos.updateInboxItem(ctxOf(c), c.var.tripId, c.req.param("id"), c.req.valid("json"))),
  )
  .post("/inbox/:id/convert", zValidator("json", InboxConvert), (c) =>
    c.json(todos.convertInboxItem(ctxOf(c), c.var.tripId, c.req.param("id"), c.req.valid("json")), 201),
  )
  .delete("/inbox/:id", (c) => {
    todos.deleteInboxItem(ctxOf(c), c.var.tripId, c.req.param("id"));
    return c.body(null, 204);
  });
