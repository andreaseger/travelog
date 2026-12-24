package io.a6.travelog.rules

import io.a6.travelog.data.Overview
import io.a6.travelog.data.Stop
import io.a6.travelog.data.StopDates
import java.time.LocalDate
import java.time.temporal.ChronoUnit

// What a change of the route does to its dates, to say it before it is sent. The server decides
// (packages/domain/src/rules/resize.ts).

fun daysBetween(
    from: String,
    to: String,
) = ChronoUnit.DAYS.between(LocalDate.parse(from), LocalDate.parse(to)).toInt()

fun addDays(
    date: String,
    days: Int,
): String = LocalDate.parse(date).plusDays(days.toLong()).toString()

/** A new Stop, and what it does to the ones after it. */
data class StopPlan(
    val arriveDate: String,
    val departDate: String,
    /** How many days the later Stops move. */
    val shift: Int,
    /** The later Stops with their new dates; none when they stay. */
    val later: List<StopDates>,
    /** Why it can't be done. */
    val problem: String?,
)

/** The route as if the Stop weren't in it. */
fun Overview.without(id: String) = copy(stops = stops.filter { it.id != id })

/** A Stop of [nights] at [position], [gap] nights after the one before it. Later Stops give way, never the Trip. */
fun Overview.planStop(
    position: Int,
    gap: Int,
    nights: Int,
): StopPlan {
    val arrive = addDays(freeFrom(position), gap)
    val depart = addDays(arrive, nights)
    val later = stops.drop(position)
    val shift = later.firstOrNull()?.let { daysBetween(it.arriveDate, depart).coerceAtLeast(0) } ?: 0
    val end = maxOf(depart, later.maxOfOrNull { addDays(it.departDate, shift) } ?: depart)
    val over = daysBetween(trip.endDate, end)
    return StopPlan(
        arrive,
        depart,
        shift,
        if (shift == 0) {
            emptyList()
        } else {
            later.map { StopDates(it.id, addDays(it.arriveDate, shift), addDays(it.departDate, shift)) }
        },
        if (over > 0) {
            "That is ${plural(over, "night")} more than fit before the Trip ends on ${dayText(trip.endDate)}. " +
                "Shorten a Stop or move the Trip's end first."
        } else {
            null
        },
    )
}

/** The first day a Stop at [position] could start. */
private fun Overview.freeFrom(position: Int) = stops.getOrNull(position - 1)?.departDate ?: trip.startDate

/** The nights without a Stop before the one at [position], or before the Trip's end. */
fun Overview.freeNights(position: Int) =
    daysBetween(freeFrom(position), stops.getOrNull(position)?.arriveDate ?: trip.endDate).coerceAtLeast(0)

/** As many nights as are free there, but no more than a first guess should have. */
fun Overview.suggestedNights(position: Int) = freeNights(position).let { if (it == 0) 2 else it.coerceAtMost(3) }

/** Why the Stops after this one can't move by [delta] days, or null. */
fun Overview.shiftProblem(
    stop: Stop,
    delta: Int,
): String? {
    val last = stops.dropWhile { it.id != stop.id }.maxOf { it.departDate }
    return if (addDays(last, delta) > trip.endDate) "The Trip ends on ${dayText(trip.endDate)}" else null
}

/** The order with a Stop one place earlier or later; null at the ends. */
fun Overview.movedStop(
    id: String,
    by: Int,
): List<String>? {
    val ids = stops.map { it.id }
    val from = ids.indexOf(id)
    if (from < 0 || from + by !in ids.indices) return null
    return ids.toMutableList().apply { add(from + by, removeAt(from)) }
}
