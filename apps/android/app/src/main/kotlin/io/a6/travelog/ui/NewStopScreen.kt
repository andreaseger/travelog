package io.a6.travelog.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.material3.TextField
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import io.a6.travelog.R
import io.a6.travelog.data.FoundCities
import io.a6.travelog.data.FoundCity
import io.a6.travelog.data.Plan
import io.a6.travelog.data.StopDates
import io.a6.travelog.data.WriteRequest
import io.a6.travelog.data.json
import io.a6.travelog.rules.dayText
import io.a6.travelog.rules.destinationOf
import io.a6.travelog.rules.planStop
import io.a6.travelog.rules.plural
import io.a6.travelog.rules.suggestedNights
import kotlinx.coroutines.launch
import kotlinx.serialization.Serializable

/** Where a new Stop is: at a Destination the Trip has, or in a city that becomes one. */
@Serializable
private data class Where(
    val name: String,
    val destinationId: String? = null,
    val city: FoundCity? = null,
)

/** A city, its place in the route and its nights. Later Stops give way; the Trip's dates stay. */
@Composable
fun NewStopScreen(
    scope: TripScope,
    page: Page.NewStop,
) {
    val app = scope.app
    val trip = scope.trip
    // As text, so it is still there when Android has stopped the app.
    var chosen by rememberSaveable { mutableStateOf<String?>(null) }
    val where = remember(chosen) { chosen?.let { json.decodeFromString<Where>(it) } }
    var position by rememberSaveable { mutableIntStateOf(page.position.coerceIn(0, trip.stops.size)) }
    var gap by rememberSaveable { mutableIntStateOf(0) }
    var nights by rememberSaveable { mutableIntStateOf(trip.suggestedNights(position)) }
    val plan = trip.planStop(position, gap, nights)
    // Trying again after a lost answer doesn't make a second one.
    val destinationId = rememberSaveable(chosen) { newKey() }
    val stopId = rememberSaveable(chosen, position, plan.arriveDate, plan.departDate) { newKey() }
    var busy by remember { mutableStateOf(false) }
    var problem by rememberSaveable { mutableStateOf<String?>(null) }
    val coroutines = rememberCoroutineScope()

    fun add(to: Where) {
        busy = true
        problem = null
        coroutines.launch {
            // It is there already when only the answer was lost: nothing may move for it a second time.
            val added = trip.stops.any { it.id == stopId }
            val requests =
                buildList<WriteRequest> {
                    if (to.city != null) add(Plan.createDestination(scope.tripId, destinationId, to.city))
                    // First, so that no two Stops ever overlap.
                    if (plan.later.isNotEmpty()) add(Plan.setStopDates(scope.tripId, plan.later))
                    val stop = StopDates(stopId, plan.arriveDate, plan.departDate)
                    add(Plan.createStop(scope.tripId, stop, to.destinationId ?: destinationId, position))
                }
            problem = if (added) null else app.changeRoute(scope.tripId, *requests.toTypedArray())
            busy = false
            if (problem == null) {
                app.say("${to.name} added")
                scope.pages.close()
            }
        }
    }
    Column(Modifier.fillMaxSize()) {
        TopBar(app, "New Stop", scope.pages::close)
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).navigationBarsPadding()) {
            if (where == null) {
                CitySearch(scope, position) {
                    chosen = json.encodeToString(it)
                    problem = null
                }
                return@Column
            }
            Field("City", where.name) { if (!busy) chosen = null }
            Column(Modifier.padding(Side), Arrangement.spacedBy(12.dp)) {
                // What is behind you is no place for a new Stop, except in the gap it was opened from.
                val places =
                    (0..trip.stops.size).filter { i ->
                        i == page.position || i == trip.stops.size ||
                            (i > 0 && trip.stops[i - 1].departDate >= scope.now.date) ||
                            (i == 0 && trip.trip.startDate >= scope.now.date)
                    }
                if (trip.stops.isNotEmpty()) {
                    Quiet("Where")
                    FlowRow(
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        for (i in places) {
                            val before = trip.stops.getOrNull(i - 1)
                            val label = before?.let { "After ${it.number}  ${trip.destinationOf(it)?.name}" } ?: "First"
                            Option(label, i == position) {
                                if (busy) return@Option
                                position = i
                                gap = 0
                                nights = trip.suggestedNights(i)
                                problem = null
                            }
                        }
                    }
                }
                Stepper(
                    "Arrive ${dayText(plan.arriveDate)}",
                    "One day earlier".takeIf { gap > 0 && !busy },
                    "One day later".takeIf { !busy },
                ) { gap += it }
                Stepper(
                    plural(nights, "night"),
                    "One night less".takeIf { nights > 1 && !busy },
                    "One night more".takeIf { !busy },
                ) { nights += it }
                Quiet(
                    "${dayText(plan.arriveDate)} – ${dayText(plan.departDate)}." +
                        if (plan.shift == 0) {
                            ""
                        } else {
                            " Every later Stop moves ${plural(plan.shift, "day")} later; " +
                                "booked Stays and Legs keep their dates."
                        },
                )
                (plan.problem ?: problem)?.let { Problem(it) }
                Action(
                    if (busy) "Adding…" else "Add Stop",
                    Modifier.fillMaxWidth(),
                    Weight.PRIMARY,
                    enabled = !busy && plan.problem == null,
                ) { add(where) }
            }
        }
    }
}

@Composable
private fun CitySearch(
    scope: TripScope,
    position: Int,
    onPick: (Where) -> Unit,
) {
    val app = scope.app
    val trip = scope.trip
    var text by rememberSaveable { mutableStateOf("") }
    val session = rememberSaveable { newKey() }
    var fetching by remember { mutableStateOf(false) }
    var problem by remember { mutableStateOf<String?>(null) }
    val coroutines = rememberCoroutineScope()
    val typed = text.trim()
    val search by app.search(typed.ifEmpty { null }, FoundCities.serializer()) { Plan.cities(it, session) }
    val focus = remember { FocusRequester() }
    LaunchedEffect(Unit) { focus.requestFocus() }
    TextField(
        text,
        {
            text = it
            problem = null
        },
        Modifier.fillMaxWidth().padding(horizontal = Side, vertical = 8.dp).focusRequester(focus),
        label = { Text("City") },
        leadingIcon = { Symbol(R.drawable.ic_search, tint = palette.muted) },
        singleLine = true,
    )
    if (typed.isEmpty()) return
    val known =
        trip.destinations.filter {
            it.name.startsWith(typed, ignoreCase = true) || it.localName?.startsWith(typed) == true
        }
    for (destination in known) {
        ListRow(
            placeName(destination.name, destination.localName),
            meta = "In this Trip",
            onClick = { onPick(Where(destination.name, destination.id)) },
        )
    }
    val found = search.value
    for (city in found?.cities.orEmpty().filter { city -> known.none { it.name == city.name } }) {
        ListRow(
            placeName(city.name, city.localName),
            meta = listOfNotNull(city.region, city.country).filter { it.isNotEmpty() }.joinToString(", "),
            onClick = { onPick(Where(city.name, city = city)) },
        )
    }
    for (town in found?.places.orEmpty()) {
        ListRow(
            town.name,
            meta = town.place,
            onClick = {
                if (!fetching) {
                    fetching = true
                    problem = null
                    coroutines.launch {
                        val answer = app.ask(Plan.city(town, session), FoundCity.serializer())
                        fetching = false
                        problem = answer.problem
                        answer.value?.let { onPick(Where(it.name, city = it)) }
                    }
                }
            },
        )
    }
    val note =
        when {
            fetching -> "Looking it up…"
            search.pending -> "Searching…"
            else -> search.problem ?: found?.note
        }
    if (note != null) Quiet(note, Modifier.padding(Side))
    problem?.let { Column(Modifier.padding(Side)) { Problem(it) } }
    if (!search.pending) {
        val before = trip.destinationOf(trip.stops.getOrNull(position - 1))
        val zone = before?.timeZone ?: trip.trip.homeTimeZone
        ListRow(
            "“$typed”",
            meta = "Without a place on the map, in the time zone of ${before?.name ?: trip.trip.homeName}",
            onClick = {
                onPick(Where(typed, city = FoundCity(typed, null, null, "", "", null, null, null, zone)))
            },
        )
    }
}

/** − and + around what they change; null where there is no further to go. */
@Composable
fun Stepper(
    text: String,
    less: String?,
    more: String?,
    modifier: Modifier = Modifier,
    onStep: (Int) -> Unit,
) = Row(modifier, verticalAlignment = Alignment.CenterVertically) {
    Step(R.drawable.ic_remove, less) { onStep(-1) }
    Text(text, Modifier.widthIn(min = 104.dp), palette.ink, style = Type.title, textAlign = TextAlign.Center)
    Step(R.drawable.ic_add, more) { onStep(1) }
}

@Composable
private fun Step(
    icon: Int,
    label: String?,
    onClick: () -> Unit,
) = if (label != null) {
    IconAction(icon, label, onClick = onClick)
} else {
    Symbol(icon, Modifier.padding(12.dp), tint = palette.free)
}
