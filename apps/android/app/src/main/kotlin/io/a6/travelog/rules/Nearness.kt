package io.a6.travelog.rules

import io.a6.travelog.data.Badge
import io.a6.travelog.data.Destination
import io.a6.travelog.data.Idea
import io.a6.travelog.data.Overview
import kotlin.math.asin
import kotlin.math.cos
import kotlin.math.pow
import kotlin.math.sin
import kotlin.math.sqrt

// Which Ideas are where, as in packages/domain/src/rules/nearness.ts (ADR 0006).

/** Something that may be on the map. */
interface Spot {
    val lat: Double?
    val lng: Double?

    val at: LatLng? get() = lat?.let { lat -> lng?.let { lng -> LatLng(lat, lng) } }
}

data class LatLng(
    val lat: Double,
    val lng: Double,
)

/** As far from a Destination's centre as an Idea still counts as in the city. */
private const val CITY_KM = 20.0
private const val EARTH_M = 6_371_000.0

/** In a straight line. */
fun metersBetween(
    a: LatLng,
    b: LatLng,
): Double {
    val lat = Math.toRadians(b.lat - a.lat) / 2
    val lng = Math.toRadians(b.lng - a.lng) / 2
    val h = sin(lat).pow(2) + cos(Math.toRadians(a.lat)) * cos(Math.toRadians(b.lat)) * sin(lng).pow(2)
    return 2 * EARTH_M * asin(sqrt(h))
}

private fun kmBetween(
    a: LatLng?,
    b: LatLng?,
) = if (a == null || b == null) Double.POSITIVE_INFINITY else metersBetween(a, b) / 1000

fun isInCity(
    at: LatLng?,
    keptWith: String?,
    destination: Destination,
) = keptWith == destination.id || kmBetween(at, destination.at) <= CITY_KM

private fun isWithinReach(
    at: LatLng?,
    keptWith: String?,
    destination: Destination,
) = isInCity(at, keptWith, destination) || kmBetween(at, destination.at) <= destination.reachKm

/** An Idea that isn't on the day shown, seen from where you are. */
data class Around(
    val idea: Idea,
    /** On another day, still to come. */
    val planned: Badge?,
    /** The date it was done, if that is behind it. */
    val done: String?,
    val meters: Double?,
)

/**
 * What else is around: in or within reach of the day's Destinations and as far around you. Nearest first,
 * what is open before what is done, and without a place last.
 */
fun around(
    ideas: List<Idea>,
    destinations: List<Destination>,
    date: String,
    you: LatLng?,
    from: LatLng?,
): List<Around> {
    val reach = destinations.maxOfOrNull { it.reachKm } ?: 0
    return ideas
        .filter { idea ->
            idea.visits.none { it.date == date } &&
                (
                    destinations.any { isWithinReach(idea.at, idea.destinationId, it) } ||
                        kmBetween(idea.at, you) <= reach
                )
        }.map { idea ->
            val planned = idea.visits.filter { it.status == "planned" }.sortedBy { it.date }
            val done = idea.visits.filter { it.status == "done" }.maxOfOrNull { it.date }
            val at = idea.at
            Around(
                idea = idea,
                planned = planned.firstOrNull { it.date > date } ?: planned.firstOrNull(),
                done = done.takeIf { planned.isEmpty() },
                meters = if (from != null && at != null) metersBetween(from, at) else null,
            )
        }.sortedWith(
            compareBy({ it.done != null }, { it.meters ?: Double.POSITIVE_INFINITY }, { it.idea.name }),
        )
}

/** What the local names around a place are written in, as a BCP 47 tag. */
fun languageAt(
    trip: Overview,
    at: LatLng?,
    keptWith: String?,
    city: String? = null,
): String? {
    trip.destinations.find { it.id == keptWith }?.let { return it.lang }
    if (at == null) return city
    val near = trip.destinations.filter { it.at != null }.minByOrNull { kmBetween(at, it.at) }
    return if (near != null && isWithinReach(at, null, near)) near.lang else city ?: near?.lang
}

/**
 * The local name to show beside a name: only in the languages the Trip shows. What somebody there is meant to
 * read (Show driver) takes the name itself instead.
 */
fun shownLocalName(
    localName: String?,
    hidden: Boolean,
    lang: String?,
    shown: List<String>,
): String? {
    if (localName.isNullOrEmpty() || hidden || shown.isEmpty()) return null
    return localName.takeIf { lang == null || shown.any { baseOf(it) == baseOf(lang) } }
}

/** What a language is switched on by: `ja-JP` is `ja`, `zh-TW` is `zh-Hant`. */
private fun baseOf(lang: String): String {
    val parts = lang.lowercase().split('-', '_')
    return when {
        parts[0] != "zh" -> parts[0]
        parts.any { it in setOf("hant", "tw", "hk", "mo") } -> "zh-Hant"
        else -> "zh"
    }
}

/** What to say to a taxi driver. */
fun driverLine(lang: String?) =
    when (lang?.let(::baseOf)) {
        "ja" -> "ここまでお願いします。"
        "ko" -> "여기로 가 주세요."
        "zh" -> "请带我去这里。"
        "zh-Hant" -> "請帶我去這裡。"
        else -> "Please take me here."
    }
