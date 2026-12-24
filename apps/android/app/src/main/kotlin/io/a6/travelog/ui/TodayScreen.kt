package io.a6.travelog.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.selection.selectable
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import io.a6.travelog.R
import io.a6.travelog.data.DayPlan
import io.a6.travelog.data.Paths
import io.a6.travelog.data.PlanItem
import io.a6.travelog.data.Segment
import io.a6.travelog.data.Stay
import io.a6.travelog.rules.HOURS_UNKNOWN
import io.a6.travelog.rules.LatLng
import io.a6.travelog.rules.dayText
import io.a6.travelog.rules.destinationOf
import io.a6.travelog.rules.durationText
import io.a6.travelog.rules.hopText
import io.a6.travelog.rules.isEntry
import io.a6.travelog.rules.isVisit
import io.a6.travelog.rules.longDayText
import io.a6.travelog.rules.movedNextTo
import io.a6.travelog.rules.nextUp
import io.a6.travelog.rules.pastEnd
import io.a6.travelog.rules.startOfHop
import io.a6.travelog.rules.stopsOn
import io.a6.travelog.rules.textAt
import io.a6.travelog.rules.textOn
import io.a6.travelog.rules.tonight
import io.a6.travelog.rules.warningFor
import io.a6.travelog.rules.weekdayText
import io.a6.travelog.rules.with
import kotlinx.coroutines.flow.drop

/** The days of the Trip, a page each; opens on today. */
@Composable
fun TodayScreen(
    scope: TripScope,
    date: String,
    onDate: (String) -> Unit,
) {
    val trip = scope.trip
    val days = trip.days
    val index = days.indexOfFirst { it.date == date }.coerceAtLeast(0)
    val pager = rememberPagerState(index) { days.size }
    val pick by rememberUpdatedState(onDate)
    LaunchedEffect(index) { if (pager.currentPage != index) pager.scrollToPage(index) }
    LaunchedEffect(pager, days) {
        snapshotFlow { pager.settledPage }.drop(1).collect { page -> days.getOrNull(page)?.let { pick(it.date) } }
    }
    var menu by rememberSaveable { mutableStateOf(false) }
    val place = trip.destinationOf(trip.stopsOn(date).lastOrNull())?.name ?: trip.trip.homeName
    Column(Modifier.fillMaxSize()) {
        TopBar(scope.app, "${if (date == scope.now.date) "Today" else dayText(date)} · $place") {
            IconAction(R.drawable.ic_add, "Add to ${dayText(date)}") { scope.pages.open(Page.Search(date = date)) }
            IconAction(R.drawable.ic_more_horiz, "More for ${dayText(date)}") { menu = true }
        }
        DayRow(days.map { it.date }, date, scope.now.date, onDate)
        Line()
        HorizontalPager(pager, Modifier.weight(1f), key = { days[it].date }) { page ->
            DayPage(scope, days[page].date)
        }
    }
    if (menu) DaySheet(scope, date) { menu = false }
}

@Composable
private fun DayRow(
    dates: List<String>,
    selected: String,
    today: String,
    onSelect: (String) -> Unit,
) {
    val index = dates.indexOf(selected).coerceAtLeast(0)
    val list = rememberLazyListState((index - 1).coerceAtLeast(0))
    LaunchedEffect(index) { list.animateScrollToItem((index - 1).coerceAtLeast(0)) }
    LazyRow(Modifier.fillMaxWidth().padding(horizontal = 12.dp), list) {
        itemsIndexed(dates, key = { _, date -> date }) { _, date ->
            val isSelected = date == selected
            Column(
                Modifier.selectable(isSelected, role = Role.Tab) { onSelect(date) }.padding(horizontal = 10.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Box(Modifier.height(42.dp), Alignment.Center) {
                    Text(
                        if (date == today) "Today" else weekdayText(date),
                        style = Type.small,
                        fontWeight = if (isSelected) FontWeight.SemiBold else null,
                        color =
                            when {
                                date == today -> palette.now
                                isSelected -> palette.ink
                                else -> palette.muted
                            },
                    )
                }
                Box(Modifier.height(2.dp).width(40.dp).background(if (isSelected) palette.ink else palette.ground))
            }
        }
    }
}

@Composable
private fun DayPage(
    scope: TripScope,
    date: String,
) {
    val answer by scope.app.answer(Paths.day(scope.tripId, date), DayPlan.serializer(), DayPlan::with)
    val actions = rememberDayActions(scope, date)
    val plan = answer.value
    if (plan == null) {
        if (answer.pending) Loading() else Empty("This day isn't on the phone", answer.problem.orEmpty())
        return
    }
    val isToday = date == scope.now.date
    val next = if (isToday) plan.nextUp(scope.now.minutes) else null
    val nextIndex = plan.items.indexOf(next)
    val later = plan.items.drop(nextIndex + 1)
    val earlier = plan.items.take(nextIndex.coerceAtLeast(0))
    var showEarlier by remember { mutableStateOf(false) }
    val list = rememberLazyListState()
    val drag =
        rememberDragOrder(
            list,
            isRow = { key -> plan.items.any { it.key == key && it.isEntry } },
            canDrop = { key, spot -> plan.movedNextTo(key, spot.key, spot.after) != null },
        )
    val rows: LazyListScope.(List<PlanItem>) -> Unit = { items ->
        itemsIndexed(items, key = { _, item -> item.key }) { _, item ->
            Column(Modifier.dragRow(drag, item.key)) { PlanRow(scope, plan, item, actions) }
        }
    }
    Box(Modifier.fillMaxSize()) {
        LazyColumn(
            Modifier.fillMaxSize().dragOrder(drag) { key, spot ->
                plan.movedNextTo(key, spot.key, spot.after)?.let(actions::reorder)
            },
            list,
            userScrollEnabled = drag.dragged == null,
        ) {
            item("head") {
                Column(Modifier.padding(horizontal = Side, vertical = 16.dp)) {
                    Heading(longDayText(date), style = Type.h1)
                    plan.tonight()?.let { Quiet("Tonight: ${it.name}") }
                    plan.pastEnd()?.let { Problem(it) }
                }
            }
            legNotes(scope, date)
            if (next != null) {
                item(next.key) { Box(Modifier.dragRow(drag, next.key)) { NextUp(scope, plan, next, actions) } }
            }
            if (isToday && next == null && plan.items.any { it.isVisit }) {
                item("over") {
                    Quiet("Everything planned for today is done.", Modifier.padding(Side, 0.dp, Side, 16.dp))
                }
            }
            // Leaving the Stay and coming back alone is no plan.
            if (plan.items.none { it.kind != "stay" }) {
                item("empty") { Empty("Nothing planned on this day", "Find an Idea or a new place with +.") }
            }
            rows(later)
            if (earlier.isNotEmpty()) {
                item("earlier") {
                    ListRow(
                        "Earlier today",
                        meta = "${earlier.size}",
                        onClick = { showEarlier = !showEarlier },
                        trailing = { Symbol(R.drawable.ic_chevron_right, modifier = Modifier.padding(12.dp)) },
                    )
                }
                if (showEarlier) rows(earlier)
            }
            item("end") { Box(Modifier.height(32.dp)) }
        }
        DragOverlay(drag) { key ->
            plan.items
                .find { it.key == key }
                ?.entry
                ?.run { idea?.name ?: note }
                .orEmpty()
        }
    }
    actions.Overlays(plan)
}

private fun LazyListScope.legNotes(
    scope: TripScope,
    date: String,
) {
    val stops = scope.trip.stopsOn(date)
    val from = stops.firstOrNull()?.takeIf { it.departDate == date }?.id
    val to = stops.lastOrNull()?.takeIf { it.arriveDate == date }?.id
    val leg = scope.trip.legs.find { it.fromStopId == from && it.toStopId == to && it.notes.isNotBlank() }
    if ((from == null && to == null) || leg == null) return
    item("leg-notes") {
        Column(Modifier.padding(horizontal = Side).padding(bottom = 16.dp)) {
            Quiet("On the way")
            Notes(leg.notes)
        }
    }
}

@Composable
private fun PlanRow(
    scope: TripScope,
    plan: DayPlan,
    item: PlanItem,
    actions: DayActions,
) {
    val local = scope.localName(item.entry?.idea)
    item.hop?.let {
        HopLine(hopText(it), it.mode, Modifier.padding(start = Side + 60.dp, end = Side, top = 6.dp, bottom = 2.dp))
    }
    val time = @Composable { Clock(item.arrive, item.anchor != null) }
    val problem = plan.warningFor(item)
    val segment = item.segment
    val stay = item.stay
    val entry = item.entry
    when {
        segment != null -> {
            ListRow(
                if (item.kind == "arrival") "Arrive · ${segment.toName}" else "${segment.fromName} → ${segment.toName}",
                meta = segmentText(segment),
                problem = problem,
                leading = time,
                trailing = { Symbol(modeIcon(segment.mode), modifier = Modifier.padding(12.dp)) },
                onClick = { actions.open(item) },
            )
        }

        item.ride != null -> {
            ListRow(
                "${item.ride.fromName} → ${item.ride.toName}",
                meta = "No times yet",
                leading = time,
                trailing = {
                    Symbol(
                        modeIcon(item.ride.modes.firstOrNull()),
                        tint = palette.muted,
                        modifier = Modifier.padding(12.dp),
                    )
                },
            )
        }

        stay != null -> {
            ListRow(
                stay.name,
                meta =
                    when (item.kind) {
                        "checkOut" -> "Check out" + stay.checkOutTime?.let { " by $it" }.orEmpty()
                        "checkIn" -> "Check in" + stay.checkInTime?.let { " from $it" }.orEmpty()
                        else -> null
                    },
                problem = problem,
                leading = time,
                trailing = { Symbol(R.drawable.ic_bed, tint = palette.muted, modifier = Modifier.padding(12.dp)) },
                onClick = { actions.open(item) },
            )
        }

        entry?.idea != null -> {
            val planned = entry.status == "planned"
            val hours = entry.idea.hours.textOn(plan.date)
            val duration = durationText(entry.durationMin ?: entry.idea.durationMin)
            ListRow(
                placeName(entry.idea.name, local),
                meta =
                    when {
                        entry.status == "skipped" -> "Skipped"
                        !planned || item.hoursProblem != null || hours == HOURS_UNKNOWN -> duration
                        else -> "$duration · $hours"
                    },
                problem = problem.takeIf { planned },
                faded = !planned,
                leading = time,
                trailing = {
                    if (entry.status != "skipped") {
                        DoneBox(entry.idea.name, entry.status == "done", plan.date < scope.now.date) {
                            actions.setStatus(item, if (it) "done" else "planned")
                        }
                    }
                    IconAction(R.drawable.ic_more_horiz, "Actions for ${entry.idea.name}") { actions.open(item) }
                },
                onClick = { actions.open(item) },
            )
        }

        else -> {
            ListRow(
                entry?.note.orEmpty(),
                leading = time,
                trailing = { IconAction(R.drawable.ic_more_horiz, "Actions for the note") { actions.open(item) } },
            )
        }
    }
}

@Composable
private fun Clock(
    time: String,
    fixed: Boolean,
) = Column(Modifier.width(48.dp)) {
    Text(time.take(5), style = Type.clock, color = palette.ink)
    if (fixed) Symbol(R.drawable.ic_lock, label = "Fixed time", size = 14.dp, tint = palette.muted)
}

@Composable
private fun HopLine(
    text: String,
    mode: String,
    modifier: Modifier = Modifier,
) = Row(modifier, Arrangement.spacedBy(6.dp), Alignment.CenterVertically) {
    Symbol(modeIcon(mode), size = 18.dp, tint = palette.muted)
    Quiet(text)
}

fun segmentText(segment: Segment): String {
    val service = listOfNotNull(segment.carrier, segment.number).joinToString(" ").ifEmpty { null }
    val next = if (segment.arriveDate != segment.departDate) " +1" else ""
    return listOfNotNull(service, "${segment.departTime} → ${segment.arriveTime}$next").joinToString(" · ")
}

/** The time as the largest thing on the screen, the place, how to get there, and what you do next. */
@Composable
private fun NextUp(
    scope: TripScope,
    plan: DayPlan,
    item: PlanItem,
    actions: DayActions,
) {
    val context = LocalContext.current
    val segment = item.segment
    val idea = item.entry?.idea
    Column(Modifier.fillMaxWidth().padding(horizontal = Side)) {
        Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
            Text("Next up", style = Type.title, color = palette.now)
            if (item.anchor != null) Symbol(R.drawable.ic_lock, label = "Fixed time", size = 16.dp, tint = palette.now)
        }
        if (item.arrive.isNotEmpty()) {
            Text(
                (segment?.departTime ?: item.arrive).take(5),
                style = Type.time,
                color = palette.now,
            )
        }
        Heading(idea?.name ?: "${segment?.fromName} → ${segment?.toName}", style = Type.h1)
        scope.localName(idea)?.let { Text(it, style = Type.h2, fontWeight = FontWeight.Normal, color = palette.muted) }
        item.hop?.let {
            HopLine(hopText(it, plan.startOfHop(item)), it.mode, Modifier.padding(top = 8.dp))
        }
        if (item.hoursProblem != null) {
            Problem(item.hoursProblem)
        } else if (idea != null) {
            val hours = idea.hours.textAt(plan.date, scope.now)
            if (hours != HOURS_UNKNOWN) Quiet(hours, Modifier.padding(top = 4.dp))
        }
        if (segment != null) {
            Quiet(segmentText(segment), Modifier.padding(top = 4.dp))
            SegmentFacts(segment)
        }
        Row(Modifier.padding(vertical = 16.dp), Arrangement.spacedBy(8.dp), Alignment.CenterVertically) {
            if (segment != null) {
                Action("To the station", Modifier.weight(1f), Weight.PRIMARY) {
                    context.open(stationLink(segment))
                }
            } else if (idea != null) {
                Action("Navigate", Modifier.weight(1f), Weight.PRIMARY) {
                    context.open(directionsLink(idea.name, idea.at, idea.placeRef, item.hop?.mode))
                }
                Action("Show driver") { actions.showDriver(idea) }
                IconAction(R.drawable.ic_more_horiz, "Actions for ${idea.name}") { actions.open(item) }
                DoneBox(idea.name, false) { actions.setStatus(item, "done") }
            }
        }
        Line()
    }
}

fun spotOf(
    lat: Double?,
    lng: Double?,
) = if (lat != null && lng != null) LatLng(lat, lng) else null

@Composable
fun SegmentFacts(segment: Segment) =
    Facts(
        "Car" to segment.coach,
        "Seat" to segment.seat,
        "Platform" to segment.platform,
        "Booking" to segment.bookingRef,
        copied = "Booking",
    )

@Composable
fun StayFacts(stay: Stay) =
    Facts(
        "Check in" to "${dayText(stay.checkInDate)}${stay.checkInTime?.let { ", from $it" }.orEmpty()}",
        "Check out" to "${dayText(stay.checkOutDate)}${stay.checkOutTime?.let { ", by $it" }.orEmpty()}",
        "Status" to statusWords[stay.bookingStatus],
        "Booking" to stay.bookingRef,
        "Address" to stay.address,
        copied = "Booking, Address",
    )

/** Label and value; what is empty is left out. Tapping a value named in [copy] copies it. */
@Composable
fun Facts(
    vararg facts: Pair<String, String?>,
    /** The ones a tap copies. */
    copied: String = "",
) {
    val context = LocalContext.current
    Column {
        // Not `continue` for the empty ones: leaving a loop early breaks Compose.
        for ((label, value) in facts.filterNot { it.second.isNullOrBlank() }) {
            val copies = label in copied
            val copy = Modifier.clickable(onClickLabel = "Copy") { context.copy(label, value.orEmpty()) }
            Row(
                Modifier
                    .fillMaxWidth()
                    .then(if (copies) copy else Modifier)
                    .heightIn(min = 44.dp)
                    .padding(vertical = 8.dp),
                Arrangement.spacedBy(12.dp),
                Alignment.CenterVertically,
            ) {
                Quiet(label, Modifier.width(80.dp))
                Text(value.orEmpty(), Modifier.weight(1f), palette.ink, style = Type.title, textAlign = TextAlign.Start)
                if (copies) Symbol(R.drawable.ic_content_copy, size = 20.dp, tint = palette.muted)
            }
            Line()
        }
    }
}
