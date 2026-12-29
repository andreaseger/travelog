# Ideas belong to a Destination, not to a Stop

> Partly superseded by [ADR 0006](0006-ideas-belong-to-the-trip-and-the-map.md): Ideas belong to the Trip and their spot on the map, and Day Trips have no Destination. Destination and Stop are still separate. Since [ADR 0010](0010-ideas-are-shared-by-all-trips.md) all Trips share their Ideas.

A Trip can visit the same city more than once. On a round trip through Korea and Japan, for example, Seoul can be the first Stop and the last. Some places are only visited as Day Trips, such as Nara while staying in Osaka. So we keep the **Destination** (the city, which holds the idea board and its notes) separate from the **Stop** (one continuous, dated stay at a Destination). Ideas belong to a Destination. Every Stop at that Destination, and every Day Trip to it, plans from the same board. A Destination can exist with no Stop at all, which is how a Day Trip is represented.

## Considered options

- **Ideas owned by a Stop.** Simpler, but the two Seoul Stops would need copied or duplicated boards, and Day Trip places would have to be squeezed into the base Stop's board.
- **Ideas found by distance from a Stop.** No assignment needed, but which board an Idea shows up on would change whenever a Stop moved, and nearby cities' boards would overlap.

## Consequences

- Destinations and Ideas belong to one Trip and are not shared across Trips. A later Trip copies Ideas from an earlier one when needed.
- When planning a Day Plan, the boards offered are those of the Stop's Destination and of any Day Trip Destinations.
