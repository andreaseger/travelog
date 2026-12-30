package io.a6.travelog.data

import io.a6.travelog.rules.Spot
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement

// What the app reads of the server's answers. The names and nullability are the server's; anything else it
// sends is ignored. apps/server/test/android-api holds an example of each answer with exactly these fields:
// a test here checks that they are all there, a test of the server that it still sends them.

@Serializable
data class Health(
    val version: String,
    val api: ApiVersion? = null,
)

@Serializable
data class ApiVersion(
    val current: Int,
    val oldest: Int,
)

/** What the server can do. */
@Serializable
data class ServerConfig(
    /** Not said by one from before there were suggestions. */
    val suggestionsEnabled: Boolean = false,
    /** Whether it can look for pictures. Those picked before show either way. */
    val picturesEnabled: Boolean = false,
)

/** A picture from Unsplash, which asks for its own address to be used and for the credit (ADR 0011). */
@Serializable
data class Picture(
    /** The photo's id at Unsplash. */
    val id: String,
    /** Of the original; what is shown is a size of it, see rules/Pictures.kt. */
    val url: String,
    /** Its page at Unsplash. */
    val page: String,
    /** `#rrggbb`: stands in until the picture is there, or without a connection. */
    val color: String?,
    val alt: String?,
    val photographer: String,
    val photographerUrl: String,
)

/** The picture a Trip or a day shows, its own or a borrowed one. */
@Serializable
data class ShownPicture(
    val id: String,
    val url: String,
    val page: String,
    val color: String?,
    val alt: String?,
    val photographer: String,
    val photographerUrl: String,
    /** What it is borrowed from; null when it is its own. */
    val from: String?,
) {
    val picture get() = Picture(id, url, page, color, alt, photographer, photographerUrl)
}

/** The subway and tram lines around a Destination. */
@Serializable
data class FoundLines(
    /** Null while the server is still asking for them. */
    val lines: List<TransitLine>?,
)

@Serializable
data class TransitLine(
    /** What stands on its signs, such as "M" or "2". */
    val ref: String?,
    /** `#rrggbb` */
    val colour: String?,
    /** Longitude first, as in GeoJSON: they go to the map as they are. */
    val paths: JsonElement,
)

/** What a place's source says about it. */
@Serializable
data class PlaceDetails(
    val ref: String,
    val address: String?,
    val openingHours: OpeningHours?,
    val phone: String?,
    val website: String?,
    /** Only of a place from the travel guide. */
    val guide: GuideWords? = null,
)

/** Each as it came, to be kept as the answer about that place. */
@Serializable
data class KnownPlaces(
    val places: List<JsonElement>,
)

@Serializable
data class OpeningHours(
    val weekdayDescriptions: List<String>,
)

@Serializable
data class GuideWords(
    val url: String,
    val description: String?,
    val directions: String?,
    val price: String?,
)

/** The newest version of this app that the server knows of. */
@Serializable
data class AppUpdate(
    val latest: Release?,
)

@Serializable
data class Release(
    /** As in 2026.12.3. */
    val version: String,
    val size: Long,
    /** Of the APK. */
    val sha256: String?,
)

@Serializable
data class User(
    val id: String,
    val email: String,
    val name: String,
)

@Serializable
data class TripSummary(
    val id: String,
    val name: String,
    val startDate: String,
    val endDate: String,
    val picture: ShownPicture? = null,
)

@Serializable
data class Overview(
    val trip: Trip,
    val destinations: List<Destination>,
    val stops: List<Stop>,
    val legs: List<Leg>,
    val days: List<TripDay>,
)

@Serializable
data class Trip(
    val id: String,
    val name: String,
    val startDate: String,
    val endDate: String,
    val homeName: String,
    val homeTimeZone: String,
    val localNames: List<String>,
    val notes: String,
    val picture: ShownPicture? = null,
)

@Serializable
data class Destination(
    val id: String,
    val name: String,
    val localName: String?,
    val localNameHidden: Boolean,
    val lang: String?,
    override val lat: Double?,
    override val lng: Double?,
    val timeZone: String,
    val reachKm: Int,
    val countryCode: String? = null,
    /** Every Stop there shows it. */
    val picture: Picture? = null,
) : Spot

@Serializable
data class Stop(
    val id: String,
    val number: Int,
    val destinationId: String,
    val arriveDate: String,
    val departDate: String,
    val nights: Int,
    val stays: List<StopStay>,
)

@Serializable
data class StopStay(
    val id: String,
    val name: String,
    val bookingStatus: String,
    val checkInDate: String,
    val checkOutDate: String,
)

/** From a Stop, or Home when it has none, to the next. */
@Serializable
data class Leg(
    val id: String,
    val fromStopId: String?,
    val toStopId: String?,
    val notes: String,
    val stopovers: List<Stopover>,
    val rides: List<Ride>,
    val selected: SelectedOption?,
    /** Of what is chosen; with nothing chosen those of every Leg Option, and tentative. */
    val modes: List<String> = emptyList(),
    val modesTentative: Boolean = true,
)

@Serializable
data class Stopover(
    val name: String,
    override val lat: Double? = null,
    override val lng: Double? = null,
    /** Set on the Leg; the Visits there say it too. */
    val date: String? = null,
    val visits: List<There> = emptyList(),
) : Spot {
    @Serializable
    data class There(
        val date: String,
    )
}

@Serializable
data class Ride(
    /** The Leg Option chosen for it. */
    val optionId: String?,
    val title: String?,
    val bookingStatus: String?,
    val modes: List<String>,
    val segmentIds: List<String>,
)

@Serializable
data class SelectedOption(
    val segments: List<LegSegment>,
)

@Serializable
data class LegSegment(
    val id: String,
    val departDate: String,
    val departTime: String,
    val arriveDate: String,
    val arriveTime: String,
    val arriveTz: String,
)

@Serializable
data class TripDay(
    val date: String,
    val dayNumber: Int,
    val stopIds: List<String>,
    val isTravelDay: Boolean,
    val visits: Int,
    val title: String? = null,
    val picture: ShownPicture? = null,
)

@Serializable
data class StopDetail(
    val id: String,
    val destination: DestinationNotes,
    val stays: List<Stay>,
)

@Serializable
data class DestinationNotes(
    val notes: String,
)

@Serializable
data class Stay(
    val id: String,
    val name: String,
    val address: String?,
    override val lat: Double?,
    override val lng: Double?,
    val checkInDate: String,
    val checkOutDate: String,
    val checkInTime: String?,
    val checkOutTime: String?,
    val bookingStatus: String,
    val bookingRef: String?,
    val notes: String,
    val placeRef: String? = null,
) : Spot

@Serializable
data class DayPlan(
    val date: String,
    val items: List<PlanItem>,
    val warnings: List<Warning>,
    /** When it starts, as worked out. */
    val start: String,
    val settings: DaySettings,
)

/** What this day alone has; null is as on every day of the Trip. */
@Serializable
data class DaySettings(
    val startTime: String?,
    val endTime: String?,
    /** A few words that tell it from the others: "Imperial core on foot". */
    val title: String? = null,
)

/** One line of a day. [kind] says which of the four it has: a Stay, a Segment, a Ride or an entry. */
@Serializable
data class PlanItem(
    val key: String,
    val kind: String,
    val arrive: String,
    val leaveMinutes: Int,
    val hop: Hop?,
    val anchor: String?,
    val stay: Stay? = null,
    val segment: Segment? = null,
    val ride: DayRide? = null,
    val entry: Entry? = null,
    /** Why a planned Visit doesn't fit the opening hours, in words. */
    val hoursProblem: String? = null,
    /** Null for what isn't worked out yet: it was added on this phone a moment ago, or offline. */
    val arriveMinutes: Int? = null,
)

@Serializable
data class Hop(
    val mode: String,
    val minutes: Int,
    val meters: Double?,
    val source: String,
)

@Serializable
data class Warning(
    val kind: String,
    val key: String? = null,
    val minutes: Double,
)

@Serializable
data class Segment(
    val id: String,
    val mode: String,
    val carrier: String?,
    val number: String?,
    val fromName: String,
    val fromCode: String?,
    val fromLat: Double?,
    val fromLng: Double?,
    val toName: String,
    val toCode: String?,
    val toLat: Double?,
    val toLng: Double?,
    val departDate: String,
    val departTime: String,
    val arriveDate: String,
    val arriveTime: String,
    val seat: String?,
    val coach: String?,
    val platform: String?,
    val bookingRef: String?,
    val notes: String,
)

/** A Ride without a Segment, so without times: they are estimates. */
@Serializable
data class DayRide(
    val fromName: String,
    val toName: String,
    val toLat: Double?,
    val toLng: Double?,
    val modes: List<String>,
)

/** A Visit, or a note. */
@Serializable
data class Entry(
    val id: String,
    val note: String?,
    val status: String,
    /** Null is as the Idea says. */
    val durationMin: Int?,
    val idea: Place?,
    /** A fixed time, such as a booking. */
    val anchorTime: String? = null,
    /** How to get here and how long it takes; null leaves it to the server. */
    val hopMode: String? = null,
    val hopMinutes: Int? = null,
    /** The Destination it was accepted as a Day Trip from. */
    val dayTripFromId: String? = null,
    /** Set on the web; kept for Undo. In minor units. */
    val price: Long? = null,
    val currency: String? = null,
)

/** An Idea as far as a Visit shows it. */
@Serializable
data class Place(
    val id: String,
    val destinationId: String?,
    val name: String,
    val localName: String?,
    val localNameHidden: Boolean,
    val category: String,
    val priority: String,
    val durationMin: Int,
    val placeRef: String?,
    override val lat: Double?,
    override val lng: Double?,
    val address: String?,
    val notes: String,
    val links: List<String>,
    val hours: PlaceHours? = null,
) : Spot

@Serializable
data class Idea(
    val id: String,
    val destinationId: String?,
    val name: String,
    val localName: String?,
    val localNameHidden: Boolean,
    val category: String,
    val priority: String,
    val durationMin: Int,
    val placeRef: String?,
    override val lat: Double?,
    override val lng: Double?,
    val address: String?,
    val notes: String,
    val links: List<String>,
    val city: City?,
    /** Not in the answer to a new one. */
    val visits: List<Badge> = emptyList(),
    val hours: PlaceHours? = null,
    /** What it goes by in All Ideas. */
    val spotId: String = "",
    val visited: Visited? = null,
    /** Set where this Trip has notes and a duration of its own; [notes] and [durationMin] are those then. */
    val ownNotes: String? = null,
    val ownDurationMin: Int? = null,
    /** The same on every Trip. */
    val picture: Picture? = null,
) : Spot {
    val hasOwn get() = ownNotes != null || ownDurationMin != null
    val place
        get() =
            Place(
                id,
                destinationId,
                name,
                localName,
                localNameHidden,
                category,
                priority,
                durationMin,
                placeRef,
                lat,
                lng,
                address,
                notes,
                links,
                hours,
            )
}

/** The last Trip that is over on which an Idea was visited. */
@Serializable
data class Visited(
    val tripId: String,
    val tripName: String,
    val date: String,
)

/** An Idea that isn't shown on the Trip it is asked about. */
@Serializable
data class HiddenIdea(
    val id: String,
    val name: String,
    val category: String,
)

/** One of All Ideas, whichever Trip it came from; its id is what a Trip's own has as `spotId`. */
@Serializable
data class SharedIdea(
    val id: String,
    val name: String,
    val localName: String?,
    val localNameHidden: Boolean,
    val category: String,
    val durationMin: Int,
    val placeRef: String?,
    override val lat: Double?,
    override val lng: Double?,
    val address: String?,
    val notes: String,
    val links: List<String>,
    val city: City?,
    val visited: Visited?,
    /** Those of the user it is on. */
    val trips: List<OnTrip>,
    /** The ids of those that may be the same place. */
    val maybeSame: List<String>,
    val picture: Picture? = null,
) : Spot {
    /** As one of a Trip, for what works on those. */
    val idea
        get() =
            Idea(
                id,
                null,
                name,
                localName,
                localNameHidden,
                category,
                "want",
                durationMin,
                placeRef,
                lat,
                lng,
                address,
                notes,
                links,
                city,
                visited = visited,
                spotId = id,
            )
}

/** That one of All Ideas is on a Trip, and the days it is on there. */
@Serializable
data class OnTrip(
    val tripId: String,
    val name: String,
    val over: Boolean,
    val hidden: Boolean,
    val dates: List<String>,
)

/** Opening hours as the server worked them out; rules/Hours.kt says them. */
@Serializable
data class PlaceHours(
    /** The usual ones, from Monday: from and to in minutes. None is closed, null isn't known. */
    val week: List<List<List<Int>>?>?,
    /** The days of the Trip that differ. */
    val days: List<OpenDay>,
    /** To read: the usual week, or the source's own words. */
    val text: List<String>,
    val checked: String,
)

@Serializable
data class OpenDay(
    val date: String,
    val open: List<List<Int>>?,
    /** A public holiday the hours say nothing about. */
    val holiday: Boolean,
)

@Serializable
data class City(
    val lang: String?,
    val name: String? = null,
    override val lat: Double? = null,
    override val lng: Double? = null,
) : Spot

/** That an Idea is on a day. */
@Serializable
data class Badge(
    val entryId: String,
    val date: String,
    val status: String,
)

@Serializable
data class InboxItem(
    val id: String,
    val url: String?,
    val title: String?,
    val text: String?,
    val destinationHintId: String?,
    /** Set once it has been made an Idea. */
    val convertedIdeaId: String? = null,
)

/** Links to files in the user's Paperless; the server doesn't have this when it has none. */
@Serializable
data class Documents(
    val documents: List<Document>,
)

@Serializable
data class Document(
    val id: String,
    /** stay, legOption, idea or trip. */
    val ownerType: String,
    val ownerId: String,
    val title: String,
    val mime: String,
    val pages: Int?,
    val size: Long?,
    val date: String?,
)

@Serializable
data class Todos(
    val manual: List<Todo>,
    val generated: List<GeneratedTodo>,
)

@Serializable
data class Todo(
    val id: String,
    val title: String,
    val notes: String,
    /** The day it is due, worked out from the two below. */
    val due: String?,
    val done: Boolean,
    /** What it is about; kept, not shown. */
    val linkType: String? = null,
    val linkId: String? = null,
    val dueDate: String? = null,
    /** "10 days before day 35", as the server has it. */
    val dueRelative: JsonElement? = null,
)

@Serializable
data class GeneratedTodo(
    val key: String,
    val kind: String,
    val title: String,
    val link: Link,
    /** Of a Conflict about the entries of a day. */
    val conflict: EntryConflict? = null,
) {
    /** What it is about: a Stop, a Stay, a Leg, a Segment, or a day by its date. */
    @Serializable
    data class Link(
        val type: String,
        val id: String,
    )
}

/** Entries on a day that is somewhere else, and what could be done about it. */
@Serializable
data class EntryConflict(
    val date: String,
    val entries: List<Entry>,
    val moveTo: Move?,
    val dayTrip: DayTrip?,
) {
    @Serializable
    data class Entry(
        val id: String,
        val name: String,
        val kind: String,
        /** The Stops near it. */
        val stopIds: List<String>,
    )

    @Serializable
    data class Move(
        val date: String,
        val stopId: String,
    )

    @Serializable
    data class DayTrip(
        val fromDestinationId: String,
        val likely: Boolean,
    )
}
