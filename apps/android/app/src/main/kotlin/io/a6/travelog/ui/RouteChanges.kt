package io.a6.travelog.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import io.a6.travelog.R
import io.a6.travelog.data.Overview
import io.a6.travelog.data.Plan
import io.a6.travelog.data.Stop
import io.a6.travelog.data.WriteRequest
import io.a6.travelog.rules.datesOfStops
import io.a6.travelog.rules.dayText
import io.a6.travelog.rules.daysBetween
import io.a6.travelog.rules.destinationOf
import io.a6.travelog.rules.movedStop
import io.a6.travelog.rules.plural
import io.a6.travelog.rules.shiftProblem
import kotlinx.coroutines.launch

private fun Overview.nameOf(stop: Stop) = destinationOf(stop)?.name ?: "This Stop"

/** More or fewer nights at a Stop, and what the ones after it do. */
@Composable
fun NightsSheet(
    scope: TripScope,
    stop: Stop,
    onClose: () -> Unit,
) = Sheet(onClose) {
    val trip = scope.trip
    val name = trip.nameOf(stop)
    val next = trip.stops.getOrNull(trip.stops.indexOfFirst { it.id == stop.id } + 1)
    var nights by rememberSaveable { mutableIntStateOf(stop.nights) }
    val change = rememberRouteChange(scope)
    val delta = nights - stop.nights

    fun resize(shift: Boolean) =
        change.send(Plan.resizeStop(scope.tripId, stop.id, nights, shift)) {
            scope.app.say("$name: ${plural(nights, "night")}") {
                scope.app.changeRouteLater(
                    scope.tripId,
                    Plan.resizeStop(scope.tripId, stop.id, stop.nights, shift),
                )
            }
            onClose()
        }
    Column(Modifier.padding(horizontal = Side), Arrangement.spacedBy(8.dp)) {
        Heading("Nights in $name")
        Stepper(
            plural(nights, "night"),
            "One night less".takeIf { nights > 1 && !change.busy },
            "One night more".takeIf { !change.busy },
        ) { nights += it }
        change.problem?.let { Problem(it) }
        if (delta != 0) Quiet("Booked Stays and Legs never move.")
    }
    if (delta == 0) return@Sheet
    val days = plural(kotlin.math.abs(delta), "day")
    val refused = trip.shiftProblem(stop, delta)
    if (next == null) {
        Choice(
            "Change to ${plural(nights, "night")}",
            refused ?: "The Trip's end stays",
            refused == null && !change.busy,
        ) {
            resize(true)
        }
        return@Sheet
    }
    Choice(
        "Shift later Stops",
        refused ?: "Every later Stop moves $days ${if (delta > 0) "later" else "earlier"}",
        refused == null && !change.busy,
    ) { resize(true) }
    val left = next.nights - delta
    val nextName = trip.nameOf(next)
    Choice(
        "${if (delta > 0) "Shorten" else "Lengthen"} $nextName",
        if (left < 1) "It would have no nights left" else "${plural(left, "night")} there; nothing else moves",
        left >= 1 && !change.busy,
    ) { resize(false) }
}

@Composable
private fun Choice(
    title: String,
    meta: String,
    enabled: Boolean,
    onClick: () -> Unit,
) = ListRow(title, meta = meta, faded = !enabled, onClick = if (enabled) onClick else null)

/** What else can be done with a Stop. */
@Composable
fun StopMenu(
    scope: TripScope,
    stop: Stop,
    onClose: () -> Unit,
    onDelete: () -> Unit,
) = Sheet(onClose) {
    val trip = scope.trip
    val name = trip.nameOf(stop)
    val at = trip.stops.indexOfFirst { it.id == stop.id }
    val change = rememberRouteChange(scope)

    fun move(ids: List<String>) {
        val before = trip.datesOfStops()
        change.send(Plan.orderStops(scope.tripId, ids)) {
            scope.app.say("$name moved, the dates with it") {
                // The order alone would lay the Stops back to back, without the nights that were free.
                scope.app.changeRouteLater(
                    scope.tripId,
                    Plan.orderStops(scope.tripId, before.map { it.id }),
                    Plan.setStopDates(scope.tripId, before),
                )
            }
            onClose()
        }
    }
    Heading(name, Modifier.padding(horizontal = Side).padding(bottom = 8.dp))
    change.problem?.let { Column(Modifier.padding(horizontal = Side, vertical = 8.dp)) { Problem(it) } }
    for ((by, ids) in listOf(-1, 1).mapNotNull { by -> trip.movedStop(stop.id, by)?.let { by to it } }) {
        val other = trip.stops[at + by].let { "${it.number}  ${trip.nameOf(it)}" }
        ListRow(
            "Move ${if (by < 0) "before" else "after"} $other",
            onClick = { if (!change.busy) move(ids) },
        )
    }
    ListRow("Add a Stop after it", onClick = {
        onClose()
        scope.pages.open(Page.NewStop(at + 1))
    })
    ListRow("Delete Stop", onClick = {
        onClose()
        onDelete()
    })
}

/** Deleting has no Undo, so it asks first. Null deletes nothing. */
@Composable
fun DeleteStop(
    scope: TripScope,
    stop: Stop?,
    onClose: () -> Unit,
) {
    if (stop == null) return
    val name = remember(stop.id) { scope.trip.nameOf(stop) }
    ConfirmDelete(
        "Delete $name?",
        "Its Stays and the Legs to and from it are deleted too. Its Ideas stay in the Trip. " +
            "Booked Stays and Legs have to be cancelled first.",
        onClose,
    ) {
        val problem = scope.app.changeRoute(scope.tripId, Plan.deleteStop(scope.tripId, stop.id))
        if (problem == null) scope.app.say("$name deleted")
        problem
    }
}

/** The Trip's dates: the calendar, and with a new start whether everything moves along. */
@Composable
fun TripDatesChange(
    scope: TripScope,
    onClose: () -> Unit,
) {
    val trip = scope.trip.trip
    var picked by remember { mutableStateOf<Pair<String, String>?>(null) }
    val change = rememberRouteChange(scope)

    fun save(
        dates: Pair<String, String>,
        everything: Boolean,
    ) = change.send(Plan.setTripDates(scope.tripId, dates.first, dates.second, everything)) {
        scope.app.say("${dayText(dates.first)} – ${dayText(dates.second)}")
        onClose()
    }
    val dates = picked
    if (dates == null) {
        TripDates(trip.startDate, trip.endDate, onClose) { from, to ->
            if (from == trip.startDate && to == trip.endDate) onClose() else picked = from to to
        }
        return
    }
    val days = daysBetween(trip.startDate, dates.first)
    Sheet(onClose) {
        Column(Modifier.padding(horizontal = Side), Arrangement.spacedBy(8.dp)) {
            Heading("${dayText(dates.first)} – ${dayText(dates.second)}")
            change.problem?.let { Problem(it) }
        }
        if (days != 0 && scope.trip.stops.isNotEmpty()) {
            Choice(
                "Move everything with it",
                "Every Stop, Stay, Leg and Day Plan moves ${plural(kotlin.math.abs(days), "day")} " +
                    "${if (days > 0) "later" else "earlier"}. What is booked keeps its dates.",
                !change.busy,
            ) { save(dates, true) }
            Choice("Only the Trip's dates", "The Stops stay where they are and must still fit", !change.busy) {
                save(dates, false)
            }
        } else {
            Choice("Change the Trip's dates", "The Stops stay where they are", !change.busy) { save(dates, false) }
        }
    }
}

/** Sends one change of the route at a time and keeps why it didn't work. */
class RouteChange(
    private val launch: (suspend () -> Unit) -> Unit,
    private val sendIt: suspend (WriteRequest) -> String?,
) {
    var busy by mutableStateOf(false)
        private set
    var problem by mutableStateOf<String?>(null)
        private set

    fun send(
        request: WriteRequest,
        onDone: () -> Unit,
    ) {
        if (busy) return
        busy = true
        problem = null
        launch {
            problem = sendIt(request)
            busy = false
            if (problem == null) onDone()
        }
    }
}

@Composable
private fun rememberRouteChange(scope: TripScope): RouteChange {
    val coroutines = rememberCoroutineScope()
    return remember(scope.tripId) {
        RouteChange({ coroutines.launch { it() } }) { scope.app.changeRoute(scope.tripId, it) }
    }
}
