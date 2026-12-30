package io.a6.travelog.data

import io.a6.travelog.rules.Spot
import io.a6.travelog.rules.StopPlan
import io.a6.travelog.rules.planStop
import io.a6.travelog.rules.without
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonObjectBuilder
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.addJsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray
import java.net.URLEncoder

// Planning: what is searched for and what is sent for it. Unlike a [Write] it needs a connection, because the
// server decides what else moves; see [Travelog.change].

@Serializable
data class FoundPlaces(
    val suggestions: List<FoundPlace>,
)

@Serializable
data class FoundPlace(
    val ref: String,
    val mainText: String,
    val secondaryText: String?,
)

@Serializable
data class FoundCities(
    val cities: List<FoundCity>,
    /** Smaller towns, from the place search; the rest about one comes from [Plan.city]. */
    val places: List<FoundTown>,
    val note: String?,
)

@Serializable
data class FoundCity(
    val name: String,
    val localName: String?,
    val lang: String?,
    val countryCode: String,
    val country: String,
    val region: String?,
    val lat: Double?,
    val lng: Double?,
    val timeZone: String,
    val placeRef: String? = null,
)

@Serializable
data class FoundTown(
    val ref: String,
    val name: String,
    val place: String?,
    val countryCode: String?,
)

/** What the travel guide lists in a Destination; [found] is null while the server is still asking it. */
@Serializable
data class FoundSuggestions(
    val found: Suggestions?,
)

@Serializable
data class Suggestions(
    /** Null when none is clearly about the Destination; then [others] are to choose from. */
    val page: GuidePage?,
    val others: List<GuideTitle>,
    /** Spoken there. */
    val lang: String?,
    val suggestions: List<Suggestion>,
)

@Serializable
data class GuidePage(
    val title: String,
    val url: String,
)

@Serializable
data class GuideTitle(
    val title: String,
    val km: Double?,
)

/** A place that could be an Idea. */
@Serializable
data class Suggestion(
    val ref: String,
    /** One of see, do, buy, eat, drink and sleep. */
    val kind: String,
    val name: String,
    val localName: String?,
    val category: String,
    /** The part of a big city. */
    val district: String?,
    /** The heading it stands under. */
    val section: String?,
    val description: String?,
    val address: String?,
    val directions: String?,
    val hours: String?,
    val price: String?,
    val phone: String?,
    val website: String?,
    /** On Wikivoyage. */
    val url: String,
    override val lat: Double?,
    override val lng: Double?,
    /** From the middle of the Destination. */
    val km: Double?,
) : Spot

/** The answer to a change of the route; an older server doesn't say how to undo it. */
@Serializable
data class RouteChanged(
    val undo: List<String>? = null,
)

/** The dates of a Stop. */
data class StopDates(
    val id: String,
    val arriveDate: String,
    val departDate: String,
)

/** A Stop to add, with the dates [plan] that were shown for it. */
data class NewStop(
    val id: String,
    /** The Destination it is at; made from [city] when the Trip doesn't have it. */
    val destinationId: String,
    val city: FoundCity?,
    val position: Int,
    val gap: Int,
    val nights: Int,
    val plan: StopPlan,
) {
    fun planIn(trip: Overview) = trip.without(id).planStop(position, gap, nights)

    /** In this order, so that no two Stops ever overlap, also when it ends half way. */
    fun requests(
        tripId: String,
        trip: Overview,
    ) = buildList {
        val isNew = trip.destinations.none { it.id == destinationId }
        if (isNew && city != null) add(Plan.createDestination(tripId, destinationId, city))
        if (plan.later.isNotEmpty()) add(Plan.setStopDates(tripId, plan.later))
        add(Plan.createStop(tripId, StopDates(id, plan.arriveDate, plan.departDate), destinationId, position))
    }
}

/** New dates for a Stop: null leaves that end where it is. */
data class StopEnds(
    val id: String,
    val arriveDate: String? = null,
    val departDate: String? = null,
)

/** What an Idea is made from: exactly one of the three. */
@Serializable
data class IdeaSource(
    val ref: String? = null,
    val url: String? = null,
    val name: String? = null,
)

/** The requests of planning. */
object Plan {
    fun places(
        typed: String,
        session: String,
        near: Spot?,
    ) = "places/autocomplete?input=${enc(typed)}&session=$session" +
        near
            ?.at
            ?.let { "&near=${it.lat.toBigDecimal().toPlainString()},${it.lng.toBigDecimal().toPlainString()}" }
            .orEmpty()

    /** [title] is a page picked from the others there were. */
    fun suggestions(
        tripId: String,
        destinationId: String,
        title: String? = null,
    ) = "trips/$tripId/destinations/$destinationId/suggestions" + title?.let { "?page=${enc(it)}" }.orEmpty()

    fun cities(
        typed: String,
        session: String,
    ) = "places/cities?q=${enc(typed)}&session=$session"

    fun city(
        town: FoundTown,
        session: String,
    ) = "places/cities/${enc(town.ref)}?name=${enc(town.name)}&session=$session" +
        town.countryCode?.let { "&country=$it" }.orEmpty()

    internal fun enc(text: String) = URLEncoder.encode(text, "UTF-8").replace("+", "%20")

    /** [session] is that of the search the place was found with. What is null, the server fills in. */
    fun createIdea(
        tripId: String,
        id: String,
        source: IdeaSource,
        session: String? = null,
        fields: IdeaFields = IdeaFields(),
    ): WriteRequest {
        val isPlace = source.ref != null || source.url != null
        return WriteRequest(
            "POST",
            Paths.ideas(tripId) + if (isPlace) "/from-place" else "",
            buildJsonObject {
                put("id", id)
                source.ref?.let { put("ref", it) }
                source.url?.let { put("url", it) }
                if (source.ref != null && session != null) put("session", session)
                put(if (isPlace) fields else fields.copy(name = fields.name ?: source.name))
            },
        )
    }

    fun updateIdea(
        tripId: String,
        id: String,
        changed: IdeaFields,
    ) = WriteRequest("PATCH", "${Paths.ideas(tripId)}/$id", buildJsonObject { put(changed) })

    /** Undoes adding it: the Trip has nothing to say about it any more. */
    fun takeBackIdea(
        tripId: String,
        id: String,
    ) = WriteRequest("DELETE", "${Paths.ideas(tripId)}/$id?takeBack=1")

    /** Only on this Trip, with its Visits; the answer has what brings them back. */
    fun hideIdea(
        tripId: String,
        id: String,
    ) = WriteRequest("POST", "${Paths.ideas(tripId)}/$id/hide")

    fun showIdea(
        tripId: String,
        id: String,
    ) = WriteRequest("PATCH", "${Paths.ideas(tripId)}/$id", buildJsonObject { put("hidden", false) })

    /** One of All Ideas, without a Trip. */
    fun createShared(
        id: String,
        source: IdeaSource,
        session: String? = null,
    ) = WriteRequest(
        "POST",
        Paths.ALL_IDEAS + if (source.name == null) "/from-place" else "",
        buildJsonObject {
            put("id", id)
            source.ref?.let { put("ref", it) }
            source.url?.let { put("url", it) }
            source.name?.let { put("name", it) }
            if (source.ref != null && session != null) put("session", session)
        },
    )

    fun updateShared(
        id: String,
        changed: IdeaFields,
    ) = WriteRequest("PATCH", "${Paths.ALL_IDEAS}/$id", buildJsonObject { put(changed) })

    /** From every Trip, with its Visits. */
    fun deleteShared(id: String) = WriteRequest("DELETE", "${Paths.ALL_IDEAS}/$id")

    /** Makes them one, which keeps the name of [id]. There is no Undo. */
    fun mergeShared(
        id: String,
        other: String,
    ) = WriteRequest("POST", "${Paths.ALL_IDEAS}/$id/merge", buildJsonObject { put("other", other) })

    /** They aren't the same place: not asked again. */
    fun keepApart(
        id: String,
        other: String,
    ) = WriteRequest("POST", "${Paths.ALL_IDEAS}/$id/keep-apart", buildJsonObject { put("other", other) })

    /** Each search counts at Unsplash: ask when it is asked for, not while someone types. */
    fun pictures(words: String) = "pictures?q=${enc(words)}"

    // Null takes the picture away.

    fun setTripPicture(
        tripId: String,
        photoId: String?,
    ) = setPicture(tripId, "trip", null, photoId)

    fun setDestinationPicture(
        tripId: String,
        id: String,
        photoId: String?,
    ) = setPicture(tripId, "destination", "id" to id, photoId)

    fun setDayPicture(
        tripId: String,
        date: String,
        photoId: String?,
    ) = setPicture(tripId, "day", "date" to date, photoId)

    /** Every Trip with the Idea shows it. */
    fun setIdeaPicture(
        tripId: String,
        id: String,
        photoId: String?,
    ) = setPicture(tripId, "idea", "id" to id, photoId)

    fun setSharedPicture(
        id: String,
        photoId: String?,
    ) = WriteRequest("PUT", "${Paths.ALL_IDEAS}/$id/picture", buildJsonObject { put("photoId", photoId) })

    private fun setPicture(
        tripId: String,
        of: String,
        which: Pair<String, String>?,
        photoId: String?,
    ) = WriteRequest(
        "PUT",
        "${Paths.trip(tripId)}/picture",
        buildJsonObject {
            put("of", of)
            which?.let { (key, value) -> put(key, value) }
            put("photoId", photoId)
        },
    )

    fun convertInbox(
        tripId: String,
        itemId: String,
        ideaId: String,
        fields: IdeaFields,
    ) = WriteRequest(
        "POST",
        "${Paths.inbox(tripId)}/$itemId/convert",
        buildJsonObject {
            put("ideaId", ideaId)
            put(fields)
        },
    )

    fun deleteInbox(
        tripId: String,
        itemId: String,
    ) = WriteRequest("DELETE", "${Paths.inbox(tripId)}/$itemId")

    fun createDestination(
        tripId: String,
        id: String,
        city: FoundCity,
    ) = WriteRequest(
        "POST",
        "trips/$tripId/destinations",
        buildJsonObject {
            put("id", id)
            put("name", city.name)
            put("localName", city.localName)
            put("lang", city.lang)
            put("countryCode", city.countryCode.ifEmpty { null })
            put("placeRef", city.placeRef)
            put("lat", city.lat)
            put("lng", city.lng)
            put("timeZone", city.timeZone)
        },
    )

    fun createStop(
        tripId: String,
        stop: StopDates,
        destinationId: String,
        position: Int,
    ) = WriteRequest(
        "POST",
        "trips/$tripId/stops",
        buildJsonObject {
            put("id", stop.id)
            put("destinationId", destinationId)
            put("arriveDate", stop.arriveDate)
            put("departDate", stop.departDate)
            put("position", position)
        },
    )

    fun setStopDates(
        tripId: String,
        stops: List<StopDates>,
    ) = WriteRequest(
        "PUT",
        "trips/$tripId/stops/dates",
        buildJsonObject {
            putJsonArray("stops") {
                for (stop in stops) {
                    addJsonObject {
                        put("id", stop.id)
                        put("arriveDate", stop.arriveDate)
                        put("departDate", stop.departDate)
                    }
                }
            }
        },
    )

    /** Moves only the ends that are given; a neighbour gives way. */
    fun setStopEnds(
        tripId: String,
        stops: List<StopEnds>,
    ) = WriteRequest(
        "PUT",
        "trips/$tripId/stops/dates",
        buildJsonObject {
            putJsonArray("stops") {
                for (stop in stops) {
                    addJsonObject {
                        put("id", stop.id)
                        stop.arriveDate?.let { put("arriveDate", it) }
                        stop.departDate?.let { put("departDate", it) }
                    }
                }
            }
        },
    )

    fun createLeg(
        tripId: String,
        id: String,
        /** Null is Home, as [to]. */
        from: String?,
        to: String?,
    ) = WriteRequest(
        "POST",
        "trips/$tripId/legs",
        buildJsonObject {
            put("id", id)
            put("fromStopId", from)
            put("toStopId", to)
        },
    )

    fun deleteLeg(
        tripId: String,
        id: String,
    ) = WriteRequest("DELETE", "trips/$tripId/legs/$id")

    /** The Ideas of Visits stay, notes are deleted. */
    fun removeEntries(
        tripId: String,
        ids: List<String>,
    ) = WriteRequest("POST", "trips/$tripId/entries/remove", buildJsonObject { putIds(ids) })

    fun moveEntries(
        tripId: String,
        ids: List<String>,
        date: String,
    ) = WriteRequest(
        "POST",
        "trips/$tripId/entries/move",
        buildJsonObject {
            putIds(ids)
            put("date", date)
        },
    )

    fun acceptDayTrip(
        tripId: String,
        ids: List<String>,
        fromDestinationId: String,
    ) = WriteRequest(
        "POST",
        "trips/$tripId/entries/day-trip",
        buildJsonObject {
            putIds(ids)
            put("fromDestinationId", fromDestinationId)
        },
    )

    private fun JsonObjectBuilder.putIds(ids: List<String>) =
        putJsonArray("ids") { ids.forEach { add(JsonPrimitive(it)) } }

    /** [shift] moves the later Stops; otherwise the next one gets shorter or longer. */
    fun resizeStop(
        tripId: String,
        id: String,
        nights: Int,
        shift: Boolean,
    ) = WriteRequest(
        "POST",
        "trips/$tripId/stops/$id/resize",
        buildJsonObject {
            put("nights", nights)
            put("mode", if (shift) "shift" else "shorten")
        },
    )

    fun orderStops(
        tripId: String,
        ids: List<String>,
    ) = WriteRequest(
        "PUT",
        "trips/$tripId/stops/order",
        buildJsonObject { putIds(ids) },
    )

    fun deleteStop(
        tripId: String,
        id: String,
    ) = WriteRequest("DELETE", "trips/$tripId/stops/$id")

    fun setTripDates(
        tripId: String,
        startDate: String,
        endDate: String,
        moveEverything: Boolean = false,
        name: String? = null,
    ) = WriteRequest(
        "PATCH",
        Paths.trip(tripId),
        buildJsonObject {
            name?.let { put("name", it) }
            put("startDate", startDate)
            put("endDate", endDate)
            if (moveEverything) put("moveEverything", true)
        },
    )

    fun setTripNotes(
        tripId: String,
        notes: String,
    ) = WriteRequest("PATCH", Paths.trip(tripId), buildJsonObject { put("notes", notes) })

    /** Takes back a change of the route: [changes] is the `undo` it was answered with. */
    fun undo(
        tripId: String,
        changes: List<String>,
    ) = WriteRequest(
        "POST",
        "trips/$tripId/undo",
        buildJsonObject { putJsonArray("changes") { changes.forEach { add(JsonPrimitive(it)) } } },
    )

    private fun JsonObjectBuilder.put(fields: IdeaFields) {
        fields.name?.let { put("name", it) }
        fields.category?.let { put("category", it) }
        fields.priority?.let { put("priority", it) }
        fields.notes?.let { put("notes", it) }
        fields.keptWith?.let { put("destinationId", it.id) }
        fields.own?.let {
            put("ownNotes", it.notes)
            put("ownDurationMin", it.durationMin)
        }
    }
}

/** What is said about an Idea; null isn't sent, so the server keeps or fills in its own. */
data class IdeaFields(
    val name: String? = null,
    val category: String? = null,
    val priority: String? = null,
    val notes: String? = null,
    val keptWith: KeptWith? = null,
    val own: Own? = null,
)

/** The notes and duration of only this Trip; with neither it goes back to the shared ones. */
data class Own(
    val notes: String? = null,
    val durationMin: Int? = null,
)

/** The Destination an Idea without a place is kept with; none with a null [id]. */
data class KeptWith(
    val id: String?,
)
