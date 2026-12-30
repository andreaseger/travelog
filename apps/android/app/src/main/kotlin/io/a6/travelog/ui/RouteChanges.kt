package io.a6.travelog.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import io.a6.travelog.R
import io.a6.travelog.data.Changed
import io.a6.travelog.data.Overview
import io.a6.travelog.data.Paths
import io.a6.travelog.data.Plan
import io.a6.travelog.data.Stop
import io.a6.travelog.data.Travelog
import io.a6.travelog.data.WriteRequest
import io.a6.travelog.rules.dayText
import io.a6.travelog.rules.daysBetween
import io.a6.travelog.rules.destinationOf
import io.a6.travelog.rules.movedStop
import io.a6.travelog.rules.plural
import io.a6.travelog.rules.shiftProblem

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
        change.send(
            Plan.resizeStop(scope.tripId, stop.id, nights, shift),
            { route -> route.stops.any { it.id == stop.id && it.nights == nights } },
        ) {
            scope.app.say("$name: ${plural(nights, "night")}", scope.app.undoOf(scope.tripId, it))
            if (change.isShown) onClose()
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
fun Choice(
    title: String,
    meta: String?,
    enabled: Boolean,
    onClick: () -> Unit,
) = ListRow(title, meta = meta, faded = !enabled, onClick = if (enabled) onClick else null)

/** What else can be done with a Stop. */
@Composable
fun StopMenu(
    scope: TripScope,
    stop: Stop,
    picture: PictureChange,
    onClose: () -> Unit,
    onDelete: () -> Unit,
) = Sheet(onClose) {
    val trip = scope.trip
    val name = trip.nameOf(stop)
    val at = trip.stops.indexOfFirst { it.id == stop.id }
    val change = rememberRouteChange(scope)

    fun move(ids: List<String>) {
        change.send(Plan.orderStops(scope.tripId, ids), { route -> route.stops.map { it.id } == ids }) {
            scope.app.say("$name moved, the dates with it", scope.app.undoOf(scope.tripId, it))
            if (change.isShown) onClose()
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
    picture.FindRow(before = onClose)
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
        scope.app
            .changeRoute(scope.tripId, Plan.deleteStop(scope.tripId, stop.id), said = "$name deleted")
            .problem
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
    ) = change.send(
        Plan.setTripDates(scope.tripId, dates.first, dates.second, everything),
        { it.trip.startDate == dates.first && it.trip.endDate == dates.second },
    ) {
        scope.app.say("${dayText(dates.first)} – ${dayText(dates.second)}")
        if (change.isShown) onClose()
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
    private val app: Travelog,
    private val tripId: String,
    /** What else has to be fetched anew before it is done. */
    private val also: List<String> = emptyList(),
) {
    var busy by mutableStateOf(false)
        private set
    var problem by mutableStateOf<String?>(null)

    /** Whether the sheet is still there to say what went wrong. */
    var isShown = true

    fun send(
        request: WriteRequest,
        /** Whether the route is as wanted: it is when only the answer got lost. */
        isDone: (Overview) -> Boolean,
        onDone: (Changed) -> Unit,
    ) {
        if (busy) return
        busy = true
        problem = null
        app.finish {
            val changed = app.changeRoute(tripId, request, also = also)
            val worked =
                changed.problem == null ||
                    app.last(Paths.trip(tripId), Overview.serializer())?.let(isDone) == true
            problem = changed.problem.takeUnless { worked }
            busy = false
            if (worked) {
                onDone(changed)
            } else if (!isShown) {
                app.say("That didn't work: ${changed.problem}")
            }
        }
    }
}

@Composable
fun rememberRouteChange(
    scope: TripScope,
    also: List<String> = emptyList(),
): RouteChange {
    val change = remember(scope.tripId) { RouteChange(scope.app, scope.tripId, also) }
    DisposableEffect(change) { onDispose { change.isShown = false } }
    // The route is another one now: it may have worked after all, or something else is offered.
    LaunchedEffect(scope.trip.stops) { if (!change.busy) change.problem = null }
    return change
}
