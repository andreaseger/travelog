# Ideas belong to the Trip and their spot on the map

> Partly superseded by [ADR 0010](0010-ideas-are-shared-by-all-trips.md): Ideas belong to no Trip, and every Trip shows the ones near its Stops. The rules below still say where each one shows.

Supersedes the part of [ADR 0001](0001-destination-separate-from-stop.md) that gives Ideas to a Destination. Destination and Stop stay separate, and a Destination still holds its notes.

An **Idea belongs to its Trip**, and its location decides where it shows. A Stop is a filtered view: the Ideas in its city, near it, and on the way to the next Stop. Planning can so start with places before there is a route, a day trip needs no Destination of its own, and an Idea near two Stops is in both without a copy.

## The rules

All in `packages/domain/src/rules/nearness.ts`, pure and shared by server and web; distances are straight lines.

- **In the city:** within 20 km of the Destination's centre.
- **Near:** within the Destination's **reach**, 130 km until the user changes it. How far a day can go depends on the trains and roads there.
- **On the way** to the next Stop: going through it is at most about 12 % longer than going straight, unless that Leg is a flight. This only decides what is offered.
- **Kept with a Destination:** `idea.destinationId` is optional and a pin. A pinned Idea counts as in that city, and it is still found everywhere else. New Ideas get one only when they have no location.
- **Day Trips and Stopovers are read from the Visits**, never stored. A day with Visits outside the city is a Day Trip there; on a Travel Day the same is a Stopover, in whichever direction it lies. An airport or station the day's Leg uses is neither.
- **A Visit is a Conflict** when it is beyond the reach of every Stop of its day (and, on a Travel Day, not on the way). "It's a day trip from Osaka" accepts exactly these Visits (`plan_entry.day_trip_from_id`).
- **Areas** (the groups in lists) go by the Destination, else by the bundled city list, else by an Idea's own name. No network call names one.

## Considered options

- **Ideas found by distance** was rejected in ADR 0001 because boards would change when a Stop moves, and nearby cities would overlap. Both turned out to be what is wanted: the list belongs to the Stop, and Kyoto's Ideas are useful from Osaka. Overlap stays clear because another Stop's own city is folded under its name.
- **Keep Destinations as containers and add more of them** (decision 81's dated Day Trips). Every day trip needed a form first, and an Idea was stuck in the container it was added to.
- **Travel time instead of distance.** Better in theory, but it needs a routing request per Idea and Stop and changes with the timetable. The adjustable reach covers it.

## Consequences

- A Trip has one list of Ideas, loaded whole and kept offline. The web app works out groups and labels from it, so queued offline changes show at once.
- Deleting a Stop or Destination never deletes Ideas.
- The dated Day Trips, `baseDestinationId` and the page `/destinations/:id` are gone. A migration turned accepted ones into accepted Visits.
- Since decision 83 a Stopover can also be set on a Leg before anything is planned there; with Visits nearby the two are one.
- A Segment can still name a Stopover Destination (`stopoverDestinationId`); it shapes the Travel Day between two trains.
