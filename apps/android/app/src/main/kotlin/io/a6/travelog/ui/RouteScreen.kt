package io.a6.travelog.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import io.a6.travelog.R
import io.a6.travelog.data.Idea
import io.a6.travelog.data.Leg
import io.a6.travelog.data.Paths
import io.a6.travelog.data.Plan
import io.a6.travelog.data.Stop
import io.a6.travelog.data.StopDetail
import io.a6.travelog.data.TripDay
import io.a6.travelog.rules.addDays
import io.a6.travelog.rules.byPriority
import io.a6.travelog.rules.dayText
import io.a6.travelog.rules.destinationOf
import io.a6.travelog.rules.freeNights
import io.a6.travelog.rules.isInCity
import io.a6.travelog.rules.pictureSearches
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
    var dating by rememberSaveable { mutableStateOf(false) }
    val today = scope.now.date
    val current = trip.stops.indexOfFirst { it.departDate >= today }
    // Opens at the Leg to the Stop you are in; two rows a Stop, with Home before them.
    val list = rememberLazyListState(if (current > 0) current * 2 + 1 else 0)
    Column(Modifier.fillMaxSize()) {
        TopBar(scope.app, trip.trip.name) {
            IconAction(R.drawable.ic_add, "Add a Stop") { scope.pages.open(Page.NewStop(trip.stops.size)) }
        }
        LazyColumn(Modifier.fillMaxSize(), list) {
            item("home") { HomeRow(trip.trip.homeName, trip.trip.startDate, "Leave home") { dating = true } }
            for (stop in trip.stops) {
                val leg = trip.legs.find { it.toStopId == stop.id }
                item("leg:${stop.id}") {
                    // Before the first Stop, a day or two on the way are no gap.
                    if (stop.number > 1) FreeNights(scope, stop.number - 1)
                    leg?.let { LegRow(it, it.dateOr(stop.arriveDate), today, onDay) }
                }
                item(stop.id) { StopRow(scope, stop) { onStop(stop.id) } }
            }
            if (trip.stops.isEmpty()) {
                item("empty") {
                    Empty("No Stops yet", "Plan where you go and how long you stay.") {
                        Action("Add a Stop", weight = Weight.PRIMARY) { scope.pages.open(Page.NewStop(0)) }
                    }
                }
            }
            item("home:end") {
                if (trip.stops.isNotEmpty()) FreeNights(scope, trip.stops.size)
                trip.legs
                    .find { it.toStopId == null && it.fromStopId != null }
                    ?.let { LegRow(it, it.dateOr(trip.trip.endDate), today, onDay) }
                HomeRow(trip.trip.homeName, trip.trip.endDate, "Back home") { dating = true }
            }
        }
    }
    if (dating) TripDatesChange(scope) { dating = false }
}

/** Nights before the Stop at [position], or before the end, that have no Stop. */
@Composable
private fun FreeNights(
    scope: TripScope,
    position: Int,
) {
    val nights = scope.trip.freeNights(position)
    val from =
        scope.trip.stops
            .getOrNull(position - 1)
            ?.departDate ?: return
    if (nights == 0) return
    ListRow(
        "No Stop yet",
        meta = "${rangeText(from, addDays(from, nights))} · ${plural(nights, "night")}",
        faded = true,
        trailing = {
            Action("Add a Stop", weight = Weight.TEXT, icon = R.drawable.ic_add) {
                scope.pages.open(Page.NewStop(position))
            }
        },
    )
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
    what: String,
    onClick: () -> Unit,
) = ListRow(
    name,
    meta = "$what ${dayText(date)}",
    leading = { Symbol(R.drawable.ic_home, tint = palette.muted) },
    trailing = {
        Symbol(R.drawable.ic_edit, Modifier.padding(12.dp), "Change the Trip's dates", 20.dp, palette.muted)
    },
    onClick = onClick,
)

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
        trailing = {
            destination?.picture?.let { Thumb(scope.app, it) }
            Symbol(R.drawable.ic_chevron_right, tint = palette.muted, modifier = Modifier.padding(12.dp))
        },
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

/** One Stop: its nights, where you sleep, its days, notes, and the Ideas in the city that have no day yet. */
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
    val documents = documentsOf(scope)
    val today = scope.now.date
    val open =
        ideas.value
            .orEmpty()
            .filter { idea ->
                destination != null && idea.visits.isEmpty() && isInCity(idea.at, idea.destinationId, destination)
            }.byPriority()
    val planner =
        rememberIdeaPlanner(scope, today.takeIf { it in stop.arriveDate..stop.departDate } ?: stop.arriveDate)
    var nights by rememberSaveable { mutableStateOf(false) }
    var menu by rememberSaveable { mutableStateOf(false) }
    var deleting by rememberSaveable { mutableStateOf(false) }
    var openedId by rememberSaveable { mutableStateOf<String?>(null) }
    val picture =
        rememberPictureChange(
            scope.app,
            destination?.name.orEmpty(),
            destination?.picture,
            destination?.pictureSearches().orEmpty(),
            listOf(Paths.trip(scope.tripId), Paths.TRIPS),
        ) { Plan.setDestinationPicture(scope.tripId, stop.destinationId, it) }
    Column(Modifier.fillMaxSize()) {
        TopBar(scope.app, "${stop.number}  ${destination?.name.orEmpty()}", onBack) {
            IconAction(R.drawable.ic_more_horiz, "More for this Stop") { menu = true }
        }
        LazyColumn(Modifier.fillMaxSize()) {
            if (picture.shown != null) item("picture") { picture.Cover() }
            item("dates") {
                ListRow(
                    "${rangeText(stop.arriveDate, stop.departDate)} · ${plural(stop.nights, "night")}",
                    trailing = {
                        Action("Change", weight = Weight.TEXT, label = "Change the nights") { nights = true }
                    },
                )
                Action(
                    "Find or add a place",
                    Modifier.fillMaxWidth().padding(horizontal = Side).padding(top = 12.dp),
                    icon = R.drawable.ic_search,
                ) { scope.pages.open(Page.Search(stopId = stop.id)) }
                SuggestIdeas(
                    scope,
                    stop.destinationId,
                    Modifier.fillMaxWidth().padding(horizontal = Side).padding(top = 8.dp),
                )
                Spacer(Modifier.height(12.dp))
            }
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
                            context.open(directionsLink(stay.name, stay.at, stay.placeRef))
                        }
                    }
                    DocumentRows(scope, "stay", stay.id, documents)
                }
                if (detail.destination.notes.isNotBlank()) {
                    item("notes") { Notes(detail.destination.notes, Modifier.padding(Side)) }
                }
            }
            item("days") { Heading("Days", Modifier.padding(Side, 24.dp, Side, 4.dp)) }
            items(trip.days.filter { it.date in stop.arriveDate..stop.departDate }, key = { it.date }) { day ->
                ListRow(
                    dayText(day.date),
                    meta = metaOf(day),
                    faded = day.date < scope.now.date,
                    leading = {
                        if (day.date == today) Text("Today", style = Type.small, color = palette.now)
                    },
                    trailing =
                        day.picture?.let {
                            { Thumb(scope.app, it.picture, Modifier.padding(end = 12.dp), width = 48.dp) }
                        },
                    onClick = { onDay(day.date) },
                )
            }
            if (open.isNotEmpty()) {
                item("ideas") { Heading("Ideas without a day", Modifier.padding(Side, 24.dp, Side, 4.dp)) }
                items(open, key = { it.id }) { idea ->
                    IdeaRow(scope, idea, { planner.choose(idea) }) { openedId = idea.id }
                }
            }
        }
    }
    planner.Overlays()
    ideas.value?.find { it.id == openedId }?.let { idea ->
        IdeaSheet(scope, idea, { planner.choose(idea) }) { openedId = null }
    }
    if (nights) NightsSheet(scope, stop) { nights = false }
    picture.Overlays()
    if (menu) StopMenu(scope, stop, picture, { menu = false }) { deleting = true }
    DeleteStop(scope, stop.takeIf { deleting }) { deleting = false }
}

/** `Travel Day · 2 Visits`, or `Free`. */
fun metaOf(day: TripDay) =
    listOfNotNull(
        day.title,
        "Travel Day".takeIf { day.isTravelDay },
        if (day.visits > 0) plural(day.visits, "Visit") else "Free".takeIf { !day.isTravelDay },
    ).joinToString(" · ")
