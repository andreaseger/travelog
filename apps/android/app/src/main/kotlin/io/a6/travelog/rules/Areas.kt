package io.a6.travelog.rules

import io.a6.travelog.data.City
import io.a6.travelog.data.Destination
import io.a6.travelog.data.Idea
import io.a6.travelog.data.Leg
import io.a6.travelog.data.Overview
import java.util.Locale
import kotlin.math.roundToInt

// The Trip's Ideas by area, as packages/domain/src/rules/nearness.ts (tripAreas, areaOnRoute) and the web's
// ideaAreas.ts have them.

/** A place is on the way when going through it is at most this much longer than going straight. */
private const val DETOUR = 1.12

/** Ideas no listed city is close to form an area when they are this close to its first one. */
private const val CLUSTER_KM = 15.0

/** Ideas go by a listed city's name only when at least one of them is this close to it. */
private const val IN_TOWN_KM = 10.0

val PRIORITIES = listOf("must", "want", "maybe")

/** Ideas close together, with one name. */
data class Area(
    val key: String,
    val name: String,
    override val lat: Double?,
    override val lng: Double?,
    /** Set when it is one of the Trip's Destinations. */
    val destinationId: String?,
    val ideas: List<Idea>,
) : Spot

/** What an area is to the route. */
sealed interface AreaPlace {
    data class In(
        val stop: Int,
    ) : AreaPlace

    data class Near(
        val stop: Int,
        val km: Double,
    ) : AreaPlace

    data class OnTheWay(
        val from: Int,
    ) : AreaPlace

    /** The nearest Stop, if the route has any. */
    data class Alone(
        val stop: Int?,
        val km: Double,
    ) : AreaPlace
}

data class PlacedArea(
    val area: Area,
    val place: AreaPlace,
)

/** The areas that still need a decision come first. */
class IdeaSections(
    /** No Stop reaches them: on the way between two first, in route order, then the biggest. */
    val open: List<PlacedArea>,
    /** Within a Stop's reach, by Stop and distance. */
    val near: List<PlacedArea>,
    /** In a Stop's own city, in route order. */
    val inStops: List<PlacedArea>,
    /** Without a location or a Destination. */
    val placeless: List<Idea>,
)

private fun <T : Spot> closest(
    at: LatLng?,
    places: Collection<T>,
    withinKm: Double,
) = places.minByOrNull { kmBetween(at, it.at) }?.takeIf { kmBetween(at, it.at) <= withinKm }

/**
 * The areas of the Ideas: the Destination one is kept with or lies in, else the listed city it is closest to,
 * else the Ideas around it. An Idea alone in its area gives it its own name, and so does the one that matters
 * most where the listed city is only the nearest town. One without a location or a Destination has no area.
 */
fun areasOf(
    ideas: List<Idea>,
    /** The Trip's; none for All Ideas. */
    destinations: List<Destination>,
): List<Area> {
    fun keyOf(city: City) = "city:%s:%.1f,%.1f".format(Locale.ROOT, city.name, city.lat, city.lng)

    fun cityKm(idea: Idea) = kmBetween(idea.at, idea.city?.takeIf { it.name != null }?.at)
    val inTown = ideas.filter { cityKm(it) <= IN_TOWN_KM }.mapTo(mutableSetOf()) { keyOf(it.city!!) }
    val own =
        ideas.associateWith { idea ->
            destinations.find { it.id == idea.destinationId } ?: closest(idea.at, destinations, CITY_KM)
        }
    val (inCity, unlisted) =
        ideas
            .filter { own[it] == null && it.at != null }
            .partition { cityKm(it) <= CITY_KM && keyOf(it.city!!) in inTown }
    // Named after the one that matters most, and in the same order whatever the list's order is.
    val leaders = mutableListOf<Idea>()
    val alone =
        unlisted
            .sortedWith(compareBy({ rank(it) }, { it.name }, { it.id }))
            .groupBy { idea -> closest(idea.at, leaders, CLUSTER_KM) ?: idea.also(leaders::add) }

    fun area(
        key: String,
        name: String,
        ideas: List<Idea>,
    ): Area {
        val only = ideas.singleOrNull()
        val points = ideas.mapNotNull { it.at }
        return Area(
            if (only == null) key else "idea:${only.id}",
            only?.name ?: name,
            points.map { it.lat }.average(),
            points.map { it.lng }.average(),
            null,
            ideas,
        )
    }
    return destinations.mapNotNull { city ->
        val here = ideas.filter { own[it] == city }.ifEmpty { return@mapNotNull null }
        Area(city.id, city.name, city.lat, city.lng, city.id, here)
    } +
        inCity.groupBy { keyOf(it.city!!) }.map { (key, here) -> area(key, here[0].city!!.name!!, here) } +
        alone.map { (leader, here) -> area("idea:${leader.id}", leader.name, here) }
}

private fun rank(idea: Idea) = PRIORITIES.indexOf(idea.priority).let { if (it < 0) PRIORITIES.size else it }

/** The ones that matter most first. */
fun List<Idea>.byPriority() = sortedWith(compareBy(::rank, { it.name }))

/** Nothing is on the way of a flight. Still open, it counts as one when every Leg Option flies (`legFlies`). */
private val Leg.flies
    get() = if (modesTentative) modes.isNotEmpty() && modes.all { it == "flight" } else "flight" in modes

private fun Overview.placeOf(area: Area): AreaPlace {
    val cities = stops.map(::destinationOf)
    val own = cities.indexOfFirst { it != null && isInCity(area.at, area.destinationId, it) }
    if (own >= 0) return AreaPlace.In(own)
    val away = cities.withIndex().filter { it.value?.at != null }.map { it to kmBetween(area.at, it.value?.at) }
    away
        .filter { (stop, km) -> km <= stop.value!!.reachKm }
        .minByOrNull { it.second }
        ?.let { (stop, km) -> return AreaPlace.Near(stop.index, km) }
    val between =
        cities.zipWithNext().withIndex().indexOfFirst { (i, ends) ->
            val straight = kmBetween(ends.first?.at, ends.second?.at)
            val leg = legs.find { it.fromStopId == stops[i].id && it.toStopId == stops[i + 1].id }
            straight > 0 && straight.isFinite() && leg?.flies != true &&
                kmBetween(ends.first?.at, area.at) + kmBetween(area.at, ends.second?.at) <= straight * DETOUR
        }
    if (between >= 0) return AreaPlace.OnTheWay(between)
    val nearest = away.filter { it.second.isFinite() }.minByOrNull { it.second }
    return AreaPlace.Alone(nearest?.first?.index, nearest?.second ?: 0.0)
}

fun Overview.sectionsOf(ideas: List<Idea>): IdeaSections {
    val areas = areasOf(ideas, destinations)
    val placed = areas.map { PlacedArea(it, placeOf(it)) }

    /** Along the route; what is on its own comes after all of it. */
    fun at(place: AreaPlace) =
        when (place) {
            is AreaPlace.In -> place.stop
            is AreaPlace.Near -> place.stop
            is AreaPlace.OnTheWay -> place.from
            is AreaPlace.Alone -> stops.size
        }
    val sorted =
        placed.sortedWith(
            compareBy(
                { at(it.place) },
                { (it.place as? AreaPlace.Near)?.km ?: 0.0 },
                { -it.area.ideas.size },
                { it.area.name },
            ),
        )
    val known = areas.flatMapTo(mutableSetOf()) { area -> area.ideas.map { it.id } }
    return IdeaSections(
        open = sorted.filter { it.place is AreaPlace.OnTheWay || it.place is AreaPlace.Alone },
        near = sorted.filter { it.place is AreaPlace.Near },
        inStops = sorted.filter { it.place is AreaPlace.In },
        placeless = ideas.filter { it.id !in known },
    )
}

/** Where a new Stop goes there: on its way, after the nearest Stop, else last. */
fun Overview.positionAt(place: AreaPlace) =
    when (place) {
        is AreaPlace.In -> place.stop + 1
        is AreaPlace.Near -> place.stop + 1
        is AreaPlace.OnTheWay -> place.from + 1
        is AreaPlace.Alone -> place.stop?.plus(1) ?: stops.size
    }

/** "In Osaka", "59 km from Beijing", "On the way Datong → Pingyao"; null when there is no route yet. */
fun Overview.textOf(place: AreaPlace): String? {
    fun name(stop: Int) = destinationOf(stops[stop])?.name.orEmpty()

    fun away(km: Double) = "%,d km".format(Locale.ENGLISH, km.roundToInt().coerceAtLeast(1))
    return when (place) {
        is AreaPlace.In -> "In ${name(place.stop)}"
        is AreaPlace.Near -> "${away(place.km)} from ${name(place.stop)}"
        is AreaPlace.OnTheWay -> "On the way ${name(place.from)} → ${name(place.from + 1)}"
        is AreaPlace.Alone -> place.stop?.let { "${away(place.km)} from ${name(it)}" }
    }
}
