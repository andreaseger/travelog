# Travelog

A personal planner for long, multi-city trips: collect ideas on the map, plan the route, then each day, and use it on a phone during the trip.

## Language

### Route

**Trip**:
One whole journey, from leaving home to coming back.
_Avoid_: Journey, plan, collection

**Destination**:
A city or area you stay in, such as Seoul or Osaka. It has notes, a Reach, a currency for new prices and a Travel mode, which every Stop there shares. Ideas belong to their spot on the map, not to it.
_Avoid_: Location, city, region, place

**Stop**:
One continuous stay at a Destination, with an arrival and a departure date. A Trip can have several Stops at the same Destination.
_Avoid_: Location, visit, city, place

**Stop view**:
The page of one Stop, one level below the Route: all of the Stop, or one of its days. It shows the Ideas in the city, near it and on the way to the next Stop.
_Avoid_: Board, Days, city page

**Day Trip**:
A day at a Stop with Visits outside its city, such as Nara from Osaka. It follows from the Visits; nothing has to be set up.
_Avoid_: Side trip, excursion

**Leg**:
Long-distance transport between two Stops, such as a flight, train, bus, ferry or car.
_Avoid_: Transfer, transport, connection, segment

**Leg Option**:
One possible way to travel a Leg, such as the 09:00 KTX or the express bus. A Leg has one or more Leg Options, and one of them is selected. On a Leg with Stopovers a Leg Option can be for some of its Rides only; then one is selected for each Ride. It can be tagged with a mode (flight, train, bus, ferry, car) before it has any Segments.
_Avoid_: Alternative, candidate, connection

**Segment**:
One vehicle within a Leg Option, such as the flight PUS→KIX or the Nankai train to Namba. A Leg Option has one or more Segments, in order.
_Avoid_: Leg (the whole trip between two Stops), hop, part

**Stopover**:
A place where you spend part of a Travel Day without a night there, such as Himeji between Osaka and Onomichi. It follows from the Visits away from both cities, or is set on the Leg before anything is planned ("Go via Himeji"). It need not lie on the way.
_Avoid_: Layover (that means waiting at the same hub), side trip

**Ride**:
The part of a Leg from one Stop or Stopover to the next, such as Onomichi → Hiroshima on the way to Kyoto. Each Ride has its own way to travel and Booking Status, unless one Leg Option covers several. A Leg without Stopovers is a single Ride.
_Avoid_: Leg (from Stop to Stop), Segment (one vehicle), hop

**Booking Status**:
How far a Leg or Stay has got: idea, planned, booked or cancelled. A Leg can also need no booking ("No booking needed"), when its ticket is bought on the spot.
_Avoid_: State, confirmed

**Home**:
Where every Trip starts and ends.
_Avoid_: Origin, base

**Stay**:
An accommodation booking at a Stop.
_Avoid_: Accommodation, lodging, hotel

**Document**:
A file in the user's Paperless, such as a booking confirmation or a ticket, linked to a Stay, a Leg Option, an Idea or the whole Trip. Everyone on the Trip can open it. Taking the link away leaves the file in Paperless.
_Avoid_: Attachment, file, upload

### Ideas and days

**Idea**:
Something you might do on a Trip. It is saved once for all Trips and belongs to its spot on the map: every Trip shows the ones near its Stops. It usually has a location, but it doesn't have to ("try sannakji"). It can be kept with a Destination, which then counts it as in the city. Its priority is must, want or maybe. Priority, days, "Keep with" and, if wanted, notes and duration are each Trip's own.
_Avoid_: Location, place, POI, wishlist item

**All Ideas**:
The page beside the Trips with every Idea on one map and in one list. Only here is an Idea deleted everywhere, or made one with another that is the same place.
_Avoid_: Library, inventory, global ideas

**Hide on this Trip**:
Stops showing an Idea on one Trip and takes its Visits there off their days. Other Trips keep it, and it can be shown again.
_Avoid_: Remove, archive, dismiss

**Visited**:
Said of an Idea that was on a day of a Trip that is over, and wasn't skipped. It can be planned again. Within a Trip a Visit is done, not visited.
_Avoid_: Been there, completed

**Suggested Idea**:
A place that the travel guide Wikivoyage lists for a Destination, offered under "Suggest Ideas". It becomes an Idea when you add it, and until then belongs to nothing.
_Avoid_: Recommendation, listing, POI

**Reach**:
How far around a Destination counts as near, in a straight line: 130 km unless changed for all Trips, a Trip or the Destination. A Visit beyond it is a Conflict. The settings call it "Day trip distance".
_Avoid_: Radius, range

**Area**:
Ideas close together under one name in a list: a Destination, a known city, or the Idea itself when it is alone.
_Avoid_: Region, cluster, group

**Ideas view**:
The Ideas near the Trip's Stops, or those everywhere, by Area, next to the Route. Areas no Stop reaches come first.
_Avoid_: Pool, board, wishlist

**Inbox**:
Links and notes saved quickly, for example from the phone's share menu, that haven't been turned into Ideas yet, and new Documents waiting to be linked.
_Avoid_: Unsorted, drafts

**Day Plan**:
The ordered route for one calendar date.
_Avoid_: Itinerary, schedule, day

**Day title**:
A few words that say what a day is about ("Imperial core on foot"), if you want one. It belongs to the Day Plan and moves with it. Without one, a day is its number and date.
_Avoid_: Theme, day name, headline

**Picture**:
A photo from Unsplash that somebody picked for a Trip, a Destination, a day or an Idea. A day without one shows that of its first Visit that has one, a Trip that of its first Stop.
_Avoid_: Cover, photo (your own), thumbnail

**Travel Day**:
A calendar date on which a Leg happens. Its Day Plan starts out with check-out, the Leg and check-in, and anything else is added around them.
_Avoid_: Transit day, moving day

**Visit**:
An Idea scheduled into a Day Plan. During the Trip it gets marked done or skipped.
_Avoid_: Stop (reserved for the route level), activity, item

**Hop**:
The travel between two consecutive entries in a Day Plan, such as hotel → temple, or the train to a Day Trip. It has a mode and an estimated duration. Without a mode of its own it follows the Travel mode of where it starts.
_Avoid_: Leg (reserved for travel between Stops), segment, transfer, route

**Anchor**:
A fixed time on a Day Plan entry, such as a restaurant booking, a timed ticket or a Leg departure. Every other time in the Day Plan is an estimate.
_Avoid_: Appointment, fixed slot

**Days**:
The phone's main screen: one day of the Trip at a time, any of them, with its map, its Day Plan and what is near. It opens on today; "Today" is only what the current date is called.
_Avoid_: Today (as a screen), Out now, Explore, Dashboard

**Nearby**:
In Days, every other Idea around, by distance: on the current date from where you are, on another day from the places planned on it. It is for filling or changing a day; finding the way is handed over to the phone's map app.
_Avoid_: Around, Discover

**Gap**:
Free time in a Day Plan after a Visit: at least an hour before the next thing, or the rest of a day that ends before the evening. Tapping it shows what is near that Visit.
_Avoid_: Slot, break

**Find**:
A place you come across on the way and record from Days. It becomes an Idea right away, or an Inbox item while offline.
_Avoid_: Capture, discovery

### Settings

**Defaults for all Trips**:
The values every Trip uses until it sets its own: Reach, currencies, local names, the Travel mode, when days start and Home. A Stop can differ from its Trip in Reach, in the currency of new prices and in the Travel mode.
_Avoid_: Global settings, preferences

**Local name**:
The name of a place in the language of its country, such as 大阪. A Trip says which languages it shows; views meant for showing to somebody there always have it.
_Avoid_: Native name, translation

**Currency for new prices**:
What a price starts in when it is added, resolved for the place it belongs to. Changing it leaves the prices already there alone.

**Currency for totals**:
What sums are converted to, and what "≈ €165" next to a price in another currency is in.
_Avoid_: Base currency, main currency

**Travel mode**:
How you usually get around somewhere: walk, transit, taxi or car. It gives the Hops starting there their mode, as far as it suits the distance: short ones are walked anyway, very long ones go by transit. Transit unless changed for all Trips, a Trip or the Destination.
_Avoid_: Transport mode, default mode, getting around

### Keeping track

**To-do**:
Something that has to be done before or during a Trip. It is either generated from a gap or conflict in the route (a Stop without a Stay, two Stops with no Leg between them, a booking that a change has made wrong) or written by hand.
_Avoid_: Task, checklist item, reminder

**Conflict**:
Something already arranged that no longer matches the route after a change, for example a hotel booked for nights that are now spent somewhere else. It is a booked Leg, a Stay (booked, or one that couldn't move with its Stop), or a Visit outside the Trip's dates or beyond the Reach of where you are that day, unless you said it is a day trip.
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

**Agent**:
Claude or another AI agent working on a person's Trips through MCP. Its changes show in the history under its name.
_Avoid_: Bot, assistant, integration

**Agent token**:
A key a person makes in Settings for an Agent that can't sign in through a browser. It reads, or reads and changes, and deletes only if allowed, like a sign-in through the consent page; it can expire and be revoked.
_Avoid_: API key, personal access token, app password
