package io.a6.travelog.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.core.net.toUri
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import io.a6.travelog.R
import io.a6.travelog.data.Idea
import io.a6.travelog.data.Leg
import io.a6.travelog.data.Paths
import io.a6.travelog.data.Stop
import io.a6.travelog.data.StopDetail
import io.a6.travelog.rules.dayText
import io.a6.travelog.rules.destinationOf
import io.a6.travelog.rules.isInCity
import io.a6.travelog.rules.plural
import io.a6.travelog.rules.rangeText
import io.a6.travelog.rules.shownLocalName
import io.a6.travelog.rules.with
import kotlinx.serialization.builtins.ListSerializer
import java.time.LocalDate

/** The Stops in order with their nights, and the Legs between them. */
@Composable
fun RouteScreen(
    scope: TripScope,
    onStop: (String) -> Unit,
    onDay: (String) -> Unit,
) {
    val trip = scope.trip
    val context = LocalContext.current
    val session by scope.app.session.collectAsStateWithLifecycle()
    val today = scope.now.date
    val current = trip.stops.indexOfFirst { it.departDate >= today }
    // Opens at the Leg to the Stop you are in; two rows a Stop, with Home before them.
    val list = rememberLazyListState(if (current > 0) current * 2 + 1 else 0)
    Column(Modifier.fillMaxSize()) {
        TopBar(scope.app, trip.trip.name)
        LazyColumn(Modifier.fillMaxSize(), list) {
            item("home") { HomeRow(trip.trip.homeName, trip.trip.startDate) }
            for (stop in trip.stops) {
                val leg = trip.legs.find { it.toStopId == stop.id }
                item("leg:${stop.id}") { leg?.let { LegRow(it, it.dateOr(stop.arriveDate), today, onDay) } }
                item(stop.id) { StopRow(scope, stop) { onStop(stop.id) } }
            }
            if (trip.stops.isEmpty()) {
                item("empty") {
                    Empty("No Stops yet", "Plan where you go and how long you stay on the web.") {
                        Action("Plan on the web", icon = R.drawable.ic_open_in_new) {
                            session?.let { context.open("${it.server}/trips/${scope.tripId}/route".toUri()) }
                        }
                    }
                }
            }
            item("home:end") {
                trip.legs
                    .find { it.toStopId == null && it.fromStopId != null }
                    ?.let { LegRow(it, it.dateOr(trip.trip.endDate), today, onDay) }
                HomeRow(trip.trip.homeName, trip.trip.endDate)
            }
        }
    }
}

private fun Leg.dateOr(date: String) =
    selected
        ?.segments
        ?.firstOrNull()
        ?.departDate ?: date

@Composable
private fun HomeRow(
    name: String,
    date: String,
) = ListRow(name, meta = dayText(date), leading = { Symbol(R.drawable.ic_home, tint = palette.muted) })

@Composable
private fun LegRow(
    leg: Leg,
    date: String,
    today: String,
    onDay: (String) -> Unit,
) {
    val segments = leg.selected?.segments.orEmpty()
    val past = date < today
    for ((i, ride) in leg.rides.withIndex()) {
        val own = segments.filter { it.id in ride.segmentIds }
        val times = own.firstOrNull()?.let { "${it.departTime} → ${own.last().arriveTime}" }
        val name = ride.title ?: "Not decided yet"
        ListRow(
            name,
            meta = listOfNotNull(dayText(date), times).joinToString(" · "),
            faded = past || ride.title == null,
            leading = { Symbol(modeIcon(ride.modes.firstOrNull()), tint = palette.muted) },
            trailing = { StatusMark(ride.bookingStatus, Modifier.padding(end = 12.dp), past) },
            onClick = { onDay(date) },
        )
        leg.stopovers.getOrNull(i)?.let {
            Quiet("Stopover · ${it.name}", Modifier.padding(start = Side + 36.dp, top = 8.dp))
        }
    }
}

@Composable
private fun StopRow(
    scope: TripScope,
    stop: Stop,
    onClick: () -> Unit,
) {
    val destination = scope.trip.destinationOf(stop)
    val stay = stop.stays.firstOrNull { it.bookingStatus != "cancelled" }
    val past = stop.departDate < scope.now.date
    ListRow(
        placeName(
            "${stop.number}  ${destination?.name.orEmpty()}",
            shownLocalName(
                destination?.localName,
                destination?.localNameHidden == true,
                destination?.lang,
                scope.trip.trip.localNames,
            ),
        ),
        faded = past,
        line = false,
        meta = "${rangeText(stop.arriveDate, stop.departDate)} · ${plural(stop.nights, "night")}",
        onClick = onClick,
        trailing = { Symbol(R.drawable.ic_chevron_right, tint = palette.muted, modifier = Modifier.padding(12.dp)) },
    )
    Row(
        Modifier.padding(horizontal = Side, vertical = 8.dp),
        Arrangement.spacedBy(12.dp),
        Alignment.CenterVertically,
    ) {
        NightBlocks(nightsOf(stop, scope.now.date), Modifier.weight(1f, fill = false))
        Quiet(stay?.name ?: "No Stay yet")
        StatusMark(stay?.bookingStatus, faded = past)
    }
    Line(Modifier.padding(horizontal = Side))
}

private fun nightsOf(
    stop: Stop,
    today: String,
): List<Night> =
    generateSequence(LocalDate.parse(stop.arriveDate)) { it.plusDays(1) }
        .map { it.toString() }
        .takeWhile { it < stop.departDate }
        .map { night ->
            val stay =
                stop.stays.find {
                    it.bookingStatus != "cancelled" && night >= it.checkInDate && night < it.checkOutDate
                }
            when {
                night == today -> Night.TONIGHT
                stay == null -> Night.FREE
                night < today -> Night.PAST
                stay.bookingStatus == "booked" -> Night.BOOKED
                else -> Night.PLANNED
            }
        }.toList()

/** One Stop: where you sleep, its days, notes, and the Ideas in the city that have no day yet. */
@Composable
fun StopScreen(
    scope: TripScope,
    stop: Stop,
    onBack: () -> Unit,
    onDay: (String) -> Unit,
) {
    val trip = scope.trip
    val context = LocalContext.current
    val destination = trip.destinationOf(stop)
    val answer by scope.app.answer(Paths.stop(scope.tripId, stop.id), StopDetail.serializer())
    val ideas by scope.app.answer(Paths.ideas(scope.tripId), ListSerializer(Idea.serializer()), List<Idea>::with)
    val today = scope.now.date
    val open =
        ideas.value
            .orEmpty()
            .filter { idea ->
                destination != null && idea.visits.isEmpty() && isInCity(idea.at, idea.destinationId, destination)
            }.sortedWith(compareBy({ priorities.indexOf(it.priority) }, { it.name }))
    val planner = rememberIdeaPlanner(scope, scope.now.date)
    Column(Modifier.fillMaxSize()) {
        TopBar(scope.app, "${stop.number}  ${destination?.name.orEmpty()}", onBack)
        LazyColumn(Modifier.fillMaxSize()) {
            val detail = answer.value
            if (detail == null) {
                item("stays") {
                    if (answer.pending) Loading() else Empty("The Stays aren't on the phone", answer.problem.orEmpty())
                }
            } else {
                items(detail.stays, key = { it.id }) { stay ->
                    Column(Modifier.padding(horizontal = Side, vertical = 12.dp)) {
                        StayText(stay)
                        Action("Navigate", Modifier.padding(top = 12.dp), icon = R.drawable.ic_navigation) {
                            context.open(directionsLink(stay.name, stay.at))
                        }
                    }
                }
                if (detail.destination.notes.isNotBlank()) {
                    item("notes") { Notes(detail.destination.notes, Modifier.padding(Side)) }
                }
            }
            item("days") { Heading("Days", Modifier.padding(Side, 24.dp, Side, 4.dp)) }
            items(trip.days.filter { it.date in stop.arriveDate..stop.departDate }, key = { it.date }) { day ->
                ListRow(
                    dayText(day.date),
                    meta =
                        listOfNotNull(
                            "Travel Day".takeIf { day.isTravelDay },
                            if (day.visits > 0) plural(day.visits, "Visit") else "Free".takeIf { !day.isTravelDay },
                        ).joinToString(" · "),
                    faded = day.date < scope.now.date,
                    leading = {
                        if (day.date == today) Text("Today", style = Type.small, color = palette.now)
                    },
                    onClick = { onDay(day.date) },
                )
            }
            if (open.isNotEmpty()) {
                item("ideas") { Heading("Ideas without a day", Modifier.padding(Side, 24.dp, Side, 4.dp)) }
                items(open, key = { it.id }) { idea ->
                    ListRow(
                        placeName(idea.name, scope.localName(idea.place, idea.city?.lang)),
                        meta = idea.priority.replaceFirstChar(Char::uppercase),
                        leading = {
                            Symbol(categoryIcons[idea.category] ?: R.drawable.ic_attractions, tint = palette.muted)
                        },
                        trailing = {
                            val label = "Put ${idea.name} on a day"
                            Action("Day", weight = Weight.TEXT, icon = R.drawable.ic_add, label = label) {
                                planner.choose(idea)
                            }
                        },
                        onClick = { planner.choose(idea) },
                    )
                }
            }
        }
    }
    planner.Overlays()
}

private val priorities = listOf("must", "want", "maybe")
