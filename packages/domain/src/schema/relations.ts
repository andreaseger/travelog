import { defineRelations } from "drizzle-orm";
import * as t from "./trip.ts";

export const relations = defineRelations(t, (r) => ({
  trip: {
    members: r.many.tripMember(),
    destinations: r.many.destination(),
    stops: r.many.stop(),
    legs: r.many.leg(),
    todos: r.many.todo(),
    inbox: r.many.inboxItem(),
    dayPlans: r.many.dayPlan(),
    dayTrips: r.many.dayTrip(),
  },
  tripMember: {
    trip: r.one.trip({ from: r.tripMember.tripId, to: r.trip.id, optional: false }),
  },
  destination: {
    trip: r.one.trip({ from: r.destination.tripId, to: r.trip.id, optional: false }),
    stops: r.many.stop(),
    ideas: r.many.idea(),
  },
  stop: {
    trip: r.one.trip({ from: r.stop.tripId, to: r.trip.id, optional: false }),
    destination: r.one.destination({ from: r.stop.destinationId, to: r.destination.id, optional: false }),
    stays: r.many.stay(),
  },
  stay: {
    stop: r.one.stop({ from: r.stay.stopId, to: r.stop.id, optional: false }),
  },
  leg: {
    trip: r.one.trip({ from: r.leg.tripId, to: r.trip.id, optional: false }),
    options: r.many.legOption(),
  },
  legOption: {
    leg: r.one.leg({ from: r.legOption.legId, to: r.leg.id, optional: false }),
    segments: r.many.segment(),
  },
  segment: {
    option: r.one.legOption({ from: r.segment.legOptionId, to: r.legOption.id, optional: false }),
  },
  idea: {
    destination: r.one.destination({ from: r.idea.destinationId, to: r.destination.id, optional: false }),
    visits: r.many.planEntry(),
  },
  planEntry: {
    idea: r.one.idea({ from: r.planEntry.ideaId, to: r.idea.id }),
  },
  dayPlan: {
    trip: r.one.trip({ from: r.dayPlan.tripId, to: r.trip.id, optional: false }),
  },
  dayTrip: {
    trip: r.one.trip({ from: r.dayTrip.tripId, to: r.trip.id, optional: false }),
    destination: r.one.destination({ from: r.dayTrip.destinationId, to: r.destination.id, optional: false }),
  },
  todo: {
    trip: r.one.trip({ from: r.todo.tripId, to: r.trip.id, optional: false }),
  },
  inboxItem: {
    trip: r.one.trip({ from: r.inboxItem.tripId, to: r.trip.id, optional: false }),
  },
}));
