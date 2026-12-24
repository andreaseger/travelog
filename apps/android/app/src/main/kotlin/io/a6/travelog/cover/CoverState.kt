package io.a6.travelog.cover

import io.a6.travelog.data.DayPlan
import io.a6.travelog.data.Overview
import io.a6.travelog.data.Segment
import io.a6.travelog.data.Stay
import io.a6.travelog.rules.Clock
import io.a6.travelog.rules.Cover
import io.a6.travelog.rules.Journey
import io.a6.travelog.rules.coverOf
import io.a6.travelog.rules.dayFor
import io.a6.travelog.rules.journeysOf
import io.a6.travelog.rules.tonight
import java.time.Instant
import java.time.LocalDate

/** Where a tap leads; as text, because it travels in an Intent. */
sealed interface Page {
    data object Home : Page

    data object Map : Page

    data object Plan : Page

    /** A Visit or a Stay, to show to a driver. */
    data class Place(
        val date: String,
        val key: String,
    ) : Page

    /** Not a page: ticks off a Visit, or takes that back. */
    data class Mark(
        val date: String,
        val key: String,
        val status: String,
    ) : Page

    val text
        get() =
            when (this) {
                Home -> "home"
                Map -> "map"
                Plan -> "plan"
                is Place -> "place|$date|$key"
                is Mark -> "mark|$date|$key|$status"
            }

    companion object {
        fun of(text: String?): Page? {
            val parts = text.orEmpty().split('|')
            return when {
                text == "home" -> Home
                text == "map" -> Map
                text == "plan" -> Plan
                parts[0] == "place" && parts.size == 3 -> Place(parts[1], parts[2])
                parts[0] == "mark" && parts.size == 4 -> Mark(parts[1], parts[2], parts[3])
                else -> null
            }
        }
    }
}

sealed interface CoverState {
    data class Message(
        val title: String,
        val text: String,
    ) : CoverState

    class Trip(
        val trip: Overview,
        val at: Instant,
        val now: Clock,
        val cover: Cover,
        /** Of today, or the first day before the Trip. */
        val date: String,
        val plan: DayPlan?,
        val tomorrow: DayPlan?,
        /** The next Segment, however far away. */
        val coming: Journey?,
        /** What the Day Plan knows of the Segment that is shown. */
        val segment: Segment?,
        /** Tonight's, and the day whose plan has it. */
        val stay: Stay?,
    ) : CoverState {
        /** There are minutes on it that run down. */
        val counting
            get() =
                cover is Cover.Riding || cover is Cover.Leaving || coming?.segment?.departDate == now.date

        companion object {
            suspend fun of(
                trip: Overview,
                at: Instant,
                planOf: suspend (String) -> DayPlan?,
            ): Trip {
                val now = Clock.now(trip, at)
                val date = trip.dayFor(now.date)
                val plan = planOf(date)
                val journeys = journeysOf(trip)
                val cover = coverOf(trip, journeys, plan, at)
                val shown =
                    when (cover) {
                        is Cover.Riding -> cover.journey
                        is Cover.Leaving -> cover.journey
                        else -> null
                    }
                return Trip(
                    trip = trip,
                    at = at,
                    now = now,
                    cover = cover,
                    date = date,
                    plan = plan,
                    tomorrow = planOf(LocalDate.parse(date).plusDays(1).toString()),
                    coming = journeys.find { it.departs > at },
                    segment =
                        shown?.segment?.let { wanted ->
                            planOf(wanted.departDate)?.items?.firstNotNullOfOrNull { item ->
                                item.segment?.takeIf { it.id == wanted.id }
                            }
                        },
                    stay = plan?.tonight(),
                )
            }
        }
    }
}
