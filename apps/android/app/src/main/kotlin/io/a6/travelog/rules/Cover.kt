package io.a6.travelog.rules

import io.a6.travelog.data.DayPlan
import io.a6.travelog.data.LegSegment
import io.a6.travelog.data.Overview
import io.a6.travelog.data.PlanItem
import java.time.DateTimeException
import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId

// What the widget on a folded phone's cover screen shows: the plan of the day, until a Segment is close.

/** So long before it leaves, a Segment takes the place of the plan. */
private val FLIGHT_LEAD = Duration.ofHours(4)
private val LEAD = Duration.ofMinutes(90)

/** A Segment in real time: its own times are local, each in the zone it is in there. */
data class Journey(
    val segment: LegSegment,
    val mode: String?,
    /** The Destination its Leg goes to, or Home. */
    val to: String,
    val departs: Instant,
    val arrives: Instant,
) {
    /** From when on it is what matters. */
    val shownFrom: Instant get() = departs - if (mode == "flight") FLIGHT_LEAD else LEAD
}

/** Every Segment of the Trip in order. One leaves in the zone the one before it arrived in. */
fun journeysOf(trip: Overview): List<Journey> =
    trip.legs
        .flatMap { leg ->
            val from = trip.destinationOf(trip.stops.find { it.id == leg.fromStopId })
            val to = trip.destinationOf(trip.stops.find { it.id == leg.toStopId })?.name ?: trip.trip.homeName
            val segments = leg.selected?.segments.orEmpty()
            segments.mapIndexed { i, segment ->
                val zone = segments.getOrNull(i - 1)?.arriveTz ?: from?.timeZone ?: trip.trip.homeTimeZone
                val ride = leg.rides.find { segment.id in it.segmentIds }
                Journey(
                    segment,
                    ride?.modes?.let { it.getOrNull(ride.segmentIds.indexOf(segment.id)) ?: it.lastOrNull() },
                    to,
                    instantOf(segment.departDate, segment.departTime, zone),
                    instantOf(segment.arriveDate, segment.arriveTime, segment.arriveTz),
                )
            }
        }.sortedBy { it.departs }

private fun instantOf(
    date: String,
    time: String,
    zone: String,
): Instant {
    val zoneId =
        try {
            ZoneId.of(zone)
        } catch (_: DateTimeException) {
            ZoneId.systemDefault()
        }
    return LocalDate
        .parse(date)
        .atTime(LocalTime.parse(time.take(5)))
        .atZone(zoneId)
        .toInstant()
}

sealed interface Cover {
    data class Riding(
        val journey: Journey,
    ) : Cover

    data class Leaving(
        val journey: Journey,
    ) : Cover

    data class Next(
        val item: PlanItem,
    ) : Cover

    /** Nothing is left of the day. */
    data object Tonight : Cover

    /** The day isn't on the phone. */
    data object Unknown : Cover

    data class Before(
        val days: Int,
    ) : Cover

    data object Over : Cover
}

/** [plan] is that of today, where the traveller is. */
fun coverOf(
    trip: Overview,
    journeys: List<Journey>,
    plan: DayPlan?,
    at: Instant,
): Cover {
    journeys.find { at >= it.departs && at < it.arrives }?.let { return Cover.Riding(it) }
    val coming = journeys.filter { it.departs > at }
    coming.firstOrNull { at >= it.shownFrom }?.let { return Cover.Leaving(it) }
    val now = Clock.now(trip, at)
    if (now.date < trip.trip.startDate) {
        return Cover.Before((LocalDate.parse(trip.trip.startDate).toEpochDay() - now.day.toEpochDay()).toInt())
    }
    if (now.date > trip.trip.endDate) return Cover.Over
    if (plan == null) return Cover.Unknown
    // A Visit nobody ticked off before the train left isn't next any more once you are somewhere else.
    val left = plan.items.indexOfLast { item -> journeys.any { it.segment.id == item.segment?.id && it.departs <= at } }
    val next = plan.copy(items = plan.items.drop(left + 1)).nextUp(now.minutes) ?: return Cover.Tonight
    val segment = next.segment ?: return Cover.Next(next)
    return coming.find { it.segment.id == segment.id }?.let { Cover.Leaving(it) } ?: Cover.Tonight
}

private val Clock.day get() = LocalDate.parse(date)

/** Whole minutes as a clock counts them: at 17:36 and some seconds, 18:24 is 48 minutes away. */
fun minutesUntil(
    then: Instant,
    at: Instant,
) = (Math.floorDiv(then.epochSecond, 60L) - Math.floorDiv(at.epochSecond, 60L)).toInt()

/** What of a day comes after an item, or all of it, without leaving the Stay and coming back. */
fun DayPlan.after(item: PlanItem?) = items.drop(items.indexOfFirst { it.key == item?.key } + 1).filter { !it.isFrame }

/** What came before an item, the latest first. */
fun DayPlan.before(item: PlanItem) = items.takeWhile { it.key != item.key }.filter { !it.isFrame }.reversed()
