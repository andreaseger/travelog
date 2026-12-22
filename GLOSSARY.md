# Travelog

A personal planner for long, multi-city trips: plan the route first, then the ideas for each city, then each day, and use it on a phone during the trip.

## Language

### Route

**Trip**:
One whole journey, from leaving home to coming back.
_Avoid_: Journey, plan, collection

**Destination**:
A city or area you go to, such as Seoul, Osaka or Nara. It holds the Ideas (its idea board), which every Stop at that Destination shares.
_Avoid_: Location, city, region, place

**Stop**:
One continuous stay at a Destination, with an arrival and a departure date. A Trip can have several Stops at the same Destination.
_Avoid_: Location, visit, city, place

**Stop view**:
The page of one Stop, one level below the Route: all of the Stop, or one of its days.
_Avoid_: Board, Days, city page

**Day Trip**:
A Destination reached and left on the same day from another Stop, without staying overnight there. It either has no Stop of its own (Nara, from Osaka), or is marked for a date although it has a Stop elsewhere in the Trip (Kyoto from Osaka on 15 April, with a Kyoto Stop later).
_Avoid_: Side trip, excursion

**Leg**:
Long-distance transport between two Stops, such as a flight, train, bus, ferry or car.
_Avoid_: Transfer, transport, connection, segment

**Leg Option**:
One possible way to travel a Leg, such as the 09:00 KTX or the express bus. A Leg has one or more Leg Options, and one of them is selected. It can be tagged with a mode (flight, train, bus, ferry, car) before it has any Segments.
_Avoid_: Alternative, candidate, connection

**Segment**:
One vehicle ride within a Leg Option, such as the flight PUS→KIX or the Nankai train to Namba. A Leg Option has one or more Segments, in order.
_Avoid_: Leg (the whole trip between two Stops), hop, part

**Stopover**:
A Destination visited between two Segments of a Leg, without staying overnight, such as Himeji between Osaka and Onomichi.
_Avoid_: Layover (that means waiting at the same hub), side trip

**Booking Status**:
How far a Leg or Stay has got: idea, planned, booked or cancelled. A Leg can also need no booking ("No booking needed"), when its ticket is bought on the spot.
_Avoid_: State, confirmed

**Home**:
Where every Trip starts and ends.
_Avoid_: Origin, base

**Stay**:
An accommodation booking at a Stop.
_Avoid_: Accommodation, lodging, hotel

### Ideas and days

**Idea**:
Something you might do at a Destination, shown in the Stop view of every Stop there. It usually has a location, but it doesn't have to ("try sannakji"). Its priority is must, want or maybe.
_Avoid_: Location, place, POI, wishlist item

**Inbox**:
Links and notes saved quickly, for example from the phone's share menu, that haven't been turned into Ideas yet.
_Avoid_: Unsorted, drafts

**Day Plan**:
The ordered route for one calendar date.
_Avoid_: Itinerary, schedule, day

**Travel Day**:
A calendar date on which a Leg happens. Its Day Plan starts out with check-out, the Leg and check-in, and anything else is added around them.
_Avoid_: Transit day, moving day

**Visit**:
An Idea scheduled into a Day Plan. During the Trip it gets marked done or skipped.
_Avoid_: Stop (reserved for the route level), activity, item

**Hop**:
The travel between two consecutive entries in a Day Plan, such as hotel → temple, or the train to a Day Trip. It has a mode and an estimated duration.
_Avoid_: Leg (reserved for travel between Stops), segment, transfer, route

**Anchor**:
A fixed time on a Day Plan entry, such as a restaurant booking, a timed ticket or a Leg departure. Every other time in the Day Plan is an estimate.
_Avoid_: Appointment, fixed slot

**Today**:
The phone's main screen during a Trip, showing the current Day Plan, what comes next and the next ticket or address.
_Avoid_: Dashboard, now view

**Out now**:
The phone's map of the Destination you are in during a Trip: the day's Visits in order, and everything else there by distance. It is for changing plans on the spot; finding the way is handed over to the phone's map app.
_Avoid_: Explore, map view

**Find**:
A place you come across on the way and record from Out now. It becomes an Idea right away, or an Inbox item while offline.
_Avoid_: Capture, discovery

### Keeping track

**To-do**:
Something that has to be done before or during a Trip. It is either generated from a gap or conflict in the route (a Stop without a Stay, two Stops with no Leg between them, a booking that a change has made wrong) or written by hand.
_Avoid_: Task, checklist item, reminder

**Conflict**:
Something already arranged that no longer matches the route after a change, for example a hotel booked for nights that are now spent somewhere else. It is a booked Leg, a Stay (booked, or one that couldn't move with its Stop), or a Visit on a day outside the Trip or one that is spent somewhere else and isn't a Day Trip there.
_Avoid_: Error, invalid booking

### People

**Owner**:
The person who created a Trip and controls who can access it.

**Co-editor**:
A person invited by the Owner who can change a Trip.
_Avoid_: Collaborator, member

**Share link**:
A read-only link to a Trip for people without an account.
_Avoid_: Public link, guest link
