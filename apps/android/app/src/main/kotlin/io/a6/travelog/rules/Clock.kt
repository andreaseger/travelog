package io.a6.travelog.rules

import io.a6.travelog.data.Leg
import io.a6.travelog.data.Overview
import io.a6.travelog.data.Stop
import java.time.DateTimeException
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.util.Locale

/**
 * "Now" on a Trip is the time where the traveller is, not the device's clock, which may still be on home
 * time. The same as tripClock.ts on the web.
 */
data class Clock(
    /** `YYYY-MM-DD`, like every date from the server. */
    val date: String,
    /** Since midnight. */
    val minutes: Int,
) {
    companion object {
        fun now(
            trip: Overview,
            at: Instant = Instant.now(),
        ) = at(at, zoneOf(trip, at))

        fun at(
            at: Instant,
            zone: String,
        ): Clock {
            val zoneId =
                try {
                    ZoneId.of(zone)
                } catch (_: DateTimeException) {
                    ZoneId.systemDefault()
                }
            val there = at.atZone(zoneId)
            return Clock(there.toLocalDate().toString(), there.hour * 60 + there.minute)
        }

        /**
         * The Destination's of the Stop under way, else Home's. Each Stop's dates are checked against today in
         * its own zone. On a Travel Day the zone of the Stop you leave holds until the Leg has arrived.
         */
        fun zoneOf(
            trip: Overview,
            at: Instant,
        ): String {
            fun zone(stop: Stop) =
                trip.destinations.find { it.id == stop.destinationId }?.timeZone ?: trip.trip.homeTimeZone

            val underWay = trip.stops.filter { at(at, zone(it)).date in it.arriveDate..it.departDate }
            var current = underWay.firstOrNull() ?: return trip.trip.homeTimeZone
            for (next in underWay.drop(1)) {
                val leg = trip.legs.find { it.fromStopId == current.id && it.toStopId == next.id }
                if (!hasArrived(leg, at)) break
                current = next
            }
            return zone(current)
        }

        /** Unknown, so no, without a selected Leg Option. */
        private fun hasArrived(
            leg: Leg?,
            at: Instant,
        ): Boolean {
            val last = leg?.selected?.segments?.lastOrNull() ?: return false
            val there = at(at, last.arriveTz)
            return there.date > last.arriveDate ||
                (there.date == last.arriveDate && there.minutes >= minutesOf(last.arriveTime))
        }
    }
}

/** `19:00` → 1140; a `+1` after it is not counted. */
fun minutesOf(time: String) = time.take(2).toInt() * 60 + time.substring(3, 5).toInt()

/** 1140 → `19:00`, also past midnight. */
fun timeOf(minutes: Int) = "%02d:%02d".format(Locale.ROOT, minutes / 60 % 24, minutes % 60)

/** The Stops of a day: two on a Travel Day. */
fun Overview.stopsOn(date: String) = stops.filter { date in it.arriveDate..it.departDate }

/** The Stops of a day; between two Stops with none on the day itself, both. As `stopsAround` in nearness.ts. */
fun Overview.stopsAround(date: String): List<Stop> {
    val today = stopsOn(date)
    if (today.isNotEmpty()) return today
    val before = stops.lastOrNull { it.departDate < date }
    val after = stops.firstOrNull { it.arriveDate > date }
    return if (before != null && after != null) listOf(before, after) else emptyList()
}

fun Overview.destinationOf(stop: Stop?) = destinations.find { it.id == stop?.destinationId }

/** Today, or the first or last day before and after the Trip. */
fun Overview.dayFor(today: String): String = today.coerceIn(trip.startDate, trip.endDate)

/** The Day Plans kept offline: today ± 2 days and the rest of the current Stop. */
fun offlineDates(
    trip: Overview,
    today: String,
): List<String> {
    val anchor = LocalDate.parse(trip.dayFor(today))
    val soon = anchor.plusDays(2).toString()
    val stopEnd = trip.stopsOn(anchor.toString()).lastOrNull()?.departDate ?: soon
    return trip.days.map { it.date }.filter { it in anchor.minusDays(2).toString()..maxOf(soon, stopEnd) }
}
