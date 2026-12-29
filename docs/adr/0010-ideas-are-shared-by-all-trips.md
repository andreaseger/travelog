# Ideas are shared by all Trips

Supersedes the part of [ADR 0006](0006-ideas-belong-to-the-trip-and-the-map.md) that gives an Idea to one Trip, and the consequence of [ADR 0001](0001-destination-separate-from-stop.md) that a later Trip copies them. Where an Idea shows is still decided by its spot on the map: the rules in `nearness.ts` stay as they are.

An **Idea belongs to no Trip.** It is saved once, for everyone on the server, and every Trip with a Stop near it shows it by itself. So places can be collected long before there is a Trip, and what one Trip didn't get to is there for the next.

## What is shared and what is a Trip's own

- **Shared** (table `spot`): name, local name, category, place and location, address, links, notes, duration.
- **The Trip's own** (table `idea`, `tripIdea` in the schema): priority, "Keep with", hidden or not, and its own notes and duration when they are to differ. Visits, Documents and To-dos belong to it as before.
- `schema.idea` reads both as one. Writing goes through `services/idea-rows.ts`.
- **An Idea that is only near** has no row of the Trip's own yet. It goes by the id `<spot>~<trip>`, and the first thing the Trip says about it makes the row with that same id. So nothing is stored for what only happens to be near, and a phone that has the list offline can put it on a day.

## The rules

- A Trip shows what is near its Stops, and whatever it added or planned itself. "Everywhere" shows all there are, and so does a Trip without Stops.
- **Hide on this Trip** takes an Idea off this Trip only, with its Visits there, and can be undone. Deleting it everywhere is only under All Ideas.
- **Visited** comes from Trips that are over: a Visit there that wasn't skipped. Trips still to come may overlap or be alternatives to each other, so they never mark anything; the details only say which other Trips have it.
- **The same place twice:** adding a place that is there takes the one there is. Two that look alike (`rules/same-place.ts`) are never merged by themselves; All Ideas asks.
- Share links, the calendar and exports have what is planned on their Trip, as before.

## The migration

It makes two Ideas one only when they are on different Trips and have the same place ref, or the same name within 1 km. Notes that differ stay as each Trip's own. Before any migration the server now saves a copy of the database beside it (`<file>.before-<migration>`, `copy-before.ts`).

## Considered options

- **Copying Ideas from one Trip to another.** Copies drift apart, and somebody has to remember to copy.
- **Owners and private Ideas.** There is one user, perhaps two who travel together. It can be added to `spot` when somebody needs it.
- **A separate word for the shared ones** ("Place", "Spot"). It would be the same thing under two names on the screen; `spot` is only the table's.
- **Storing a row for every Idea near a Trip.** Each move of a Stop would have to add and remove rows.

## Consequences

- Everyone on the server sees all Ideas, though only the names of Trips they are on themselves. An Idea on somebody else's Trip can't be deleted by you, only hidden.
- What is changed in an Idea changes on every Trip, unless its notes are only for one.
- Deleting a Trip keeps its Ideas.
