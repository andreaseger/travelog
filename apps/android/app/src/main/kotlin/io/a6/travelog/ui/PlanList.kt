package io.a6.travelog.ui

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import io.a6.travelog.R
import io.a6.travelog.data.DayPlan
import io.a6.travelog.data.PlanItem
import io.a6.travelog.data.Segment
import io.a6.travelog.data.Stay
import io.a6.travelog.rules.Gap
import io.a6.travelog.rules.HOURS_UNKNOWN
import io.a6.travelog.rules.LatLng
import io.a6.travelog.rules.dayText
import io.a6.travelog.rules.durationText
import io.a6.travelog.rules.gaps
import io.a6.travelog.rules.hopText
import io.a6.travelog.rules.isEntry
import io.a6.travelog.rules.isVisit
import io.a6.travelog.rules.movedNextTo
import io.a6.travelog.rules.nextUp
import io.a6.travelog.rules.pastEnd
import io.a6.travelog.rules.startOfHop
import io.a6.travelog.rules.stopsOn
import io.a6.travelog.rules.textAt
import io.a6.travelog.rules.timeOf
import io.a6.travelog.rules.tonight
import io.a6.travelog.rules.warningFor

/**
 * The day's plan: on today what is next up first, then the rest, with what is behind you folded away; on a day to
 * come all of it, with the room it has between its Visits.
 */
@Composable
fun PlanList(
    scope: TripScope,
    day: DayView,
    /** The sheet is all the way up: Next up is as large as it goes. */
    large: Boolean,
    onSelect: (String) -> Unit,
    /** Shows what is near an Idea. */
    onLookAround: (String) -> Unit,
    onNearby: () -> Unit,
) {
    val date = day.date
    val actions = rememberDayActions(scope, date)
    val plan = day.plan
    if (plan == null) {
        if (day.answer.pending) Loading() else Empty("This day isn't on the phone", day.answer.problem.orEmpty())
        return
    }
    val isToday = date == scope.now.date
    val next = day.next
    val nextIndex = plan.items.indexOf(next)
    val later = plan.items.drop(nextIndex + 1)
    val earlier = plan.items.take(nextIndex.coerceAtLeast(0))
    val gaps = remember(plan) { if (date > scope.now.date) plan.gaps() else emptyMap() }
    var showEarlier by rememberSaveable { mutableStateOf(false) }
    val picture = rememberDayPicture(scope, day)
    val cover: LazyListScope.() -> Unit = {
        if (picture.shown != null) item("cover") { picture.Cover(height = LowCover) }
    }
    val list = rememberLazyListState()
    val drag =
        rememberDragOrder(
            list,
            isRow = { key -> plan.items.any { it.key == key && it.isEntry } },
            canDrop = { key, spot -> plan.movedNextTo(key, spot.key, spot.after) != null },
        )
    val rows: LazyListScope.(List<PlanItem>) -> Unit = { items ->
        itemsIndexed(items, key = { _, item -> item.key }) { _, item ->
            Column(Modifier.dragRow(drag, item.key)) {
                PlanRow(scope, plan, item, day.numberOf(item), actions, onSelect)
                gaps[item.key]?.let { gap -> GapRow(gap) { item.entry?.idea?.let { onLookAround(it.id) } } }
            }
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
            if (!isToday) cover()
            plan.settings.title?.let {
                item("title") {
                    Text(it, Modifier.padding(Side, 12.dp, Side, 0.dp), style = Type.h2, fontWeight = FontWeight.Normal)
                }
            }
            plan.pastEnd()?.let { item("past-end") { Box(Modifier.padding(Side, 12.dp, Side, 0.dp)) { Problem(it) } } }
            if (!isToday) item("about") { About(scope, day) }
            legNotes(scope, date)
            if (next != null) {
                item(next.key) {
                    Box(Modifier.dragRow(drag, next.key)) { NextUp(scope, plan, next, actions, large, onSelect) }
                }
            }
            if (isToday && next == null && plan.items.any { it.isVisit }) {
                item("over") { Quiet("Everything planned for today is done.", Modifier.padding(Side, 16.dp)) }
            }
            // Leaving the Stay and coming back alone is no plan.
            if (plan.items.none { it.kind != "stay" }) {
                item("empty") {
                    Empty(
                        if (isToday) "Nothing planned today" else "Nothing planned on this day",
                        if (day.here.isEmpty()) {
                            "This day is outside every Stop."
                        } else {
                            "Add a place with +, or pick one of the Ideas around ${day.here.last().name}."
                        },
                    ) { if (day.here.isNotEmpty()) Action("See what's near", onClick = onNearby) }
                }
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
            if (isToday) {
                item("about") { About(scope, day) }
                // What is next comes first; the picture is there to scroll to.
                cover()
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
    picture.Overlays()
}

/** Which day of the Trip it is and where you sleep. */
@Composable
private fun About(
    scope: TripScope,
    day: DayView,
) {
    val trip = scope.trip
    val of = trip.days.find { it.date == day.date }
    val stay = day.plan?.tonight()
    val sleeping = trip.stops.any { day.date >= it.arriveDate && day.date < it.departDate }
    Quiet(
        listOfNotNull(
            of?.let { "Day ${it.dayNumber}" },
            "Travel Day".takeIf { of?.isTravelDay == true },
            stay?.let { "Tonight: ${it.name}" } ?: "No Stay yet".takeIf { sleeping && day.date >= scope.now.date },
        ).joinToString(" · "),
        Modifier.padding(horizontal = Side, vertical = 12.dp),
    )
}

/** Room for one more: a tap shows what is near the Visit before it. */
@Composable
private fun GapRow(
    gap: Gap,
    onClick: () -> Unit,
) = Row(
    Modifier
        .fillMaxWidth()
        .clickable(role = Role.Button, onClick = onClick)
        .heightIn(min = 48.dp)
        .padding(start = Side + 60.dp, end = Side),
    Arrangement.spacedBy(6.dp),
    Alignment.CenterVertically,
) {
    Symbol(R.drawable.ic_add, size = 20.dp, tint = palette.muted)
    Quiet(
        if (gap.minutes ==
            null
        ) {
            "Free from ${timeOf(gap.from)} · see what's near"
        } else {
            "${durationText(gap.minutes)} free · see what's near"
        },
    )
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
    number: Int?,
    actions: DayActions,
    onSelect: (String) -> Unit,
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
            val hours = entry.idea.hours.textAt(plan.date, scope.now)
            val duration = durationText(entry.durationMin ?: entry.idea.durationMin)
            ListRow(
                placeName((number?.let { "$it. " }).orEmpty() + entry.idea.name, local),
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
                onClick = { onSelect(entry.idea.id) },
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

/**
 * What you do next and how to get there. [large] has the time as the largest thing on the screen; otherwise it is
 * small, so the map and the rest of the day have room.
 */
@Composable
private fun NextUp(
    scope: TripScope,
    plan: DayPlan,
    item: PlanItem,
    actions: DayActions,
    large: Boolean,
    onSelect: (String) -> Unit,
) {
    val context = LocalContext.current
    val segment = item.segment
    val idea = item.entry?.idea
    val time = (segment?.departTime ?: item.arrive).take(5)
    val open = { if (idea != null) onSelect(idea.id) else actions.open(item) }
    Column(Modifier.fillMaxWidth()) {
        Column(Modifier.fillMaxWidth().clickable(onClick = open).padding(start = Side, end = Side, top = 12.dp)) {
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                Text(if (large) "Next up" else "Next up $time".trim(), style = Type.title, color = palette.now)
                if (item.anchor != null) {
                    Symbol(R.drawable.ic_lock, label = "Fixed time", size = 16.dp, tint = palette.now)
                }
            }
            if (large && time.isNotEmpty()) Text(time, style = Type.time, color = palette.now)
            Heading(
                idea?.name ?: "${segment?.fromName} → ${segment?.toName}",
                style = if (large) Type.h1 else Type.h2,
            )
            if (large) {
                scope.localName(idea)?.let {
                    Text(it, style = Type.h2, fontWeight = FontWeight.Normal, color = palette.muted)
                }
            }
            item.hop?.let {
                HopLine(
                    hopText(it, plan.startOfHop(item)),
                    it.mode,
                    Modifier.padding(top = if (large) 8.dp else 4.dp),
                )
            }
            if (item.hoursProblem != null) {
                Problem(item.hoursProblem)
            } else if (idea != null && large) {
                val hours = idea.hours.textAt(plan.date, scope.now)
                if (hours != HOURS_UNKNOWN) Quiet(hours, Modifier.padding(top = 4.dp))
            }
            if (segment != null) {
                Quiet(segmentText(segment), Modifier.padding(top = 4.dp))
                SegmentFacts(segment)
            }
        }
        Row(
            Modifier.padding(start = Side, end = 8.dp, top = 12.dp, bottom = 12.dp),
            Arrangement.spacedBy(8.dp),
            Alignment.CenterVertically,
        ) {
            if (segment != null) {
                Action("To the station", Modifier.weight(1f).padding(end = 12.dp), Weight.PRIMARY) {
                    context.open(stationLink(segment))
                }
            } else if (idea != null) {
                Action("Navigate", Modifier.weight(1f), Weight.PRIMARY) {
                    context.open(directionsLink(idea.name, idea.at, idea.placeRef, item.hop?.mode))
                }
                Action("Show driver") { actions.showDriver(idea) }
                DoneBox(idea.name, false) { actions.setStatus(item, "done") }
                IconAction(R.drawable.ic_more_horiz, "Actions for ${idea.name}") { actions.open(item) }
            }
        }
        Line(Modifier.padding(horizontal = Side))
    }
}

/** What is next up in one line, while the map has the screen. */
@Composable
fun RowScope.NextUpLine(
    item: PlanItem,
    onOpen: () -> Unit,
) {
    val context = LocalContext.current
    val segment = item.segment
    val idea = item.entry?.idea
    Column(
        Modifier
            .weight(1f)
            .clickable(onClick = onOpen)
            .padding(start = Side, end = 8.dp, top = 4.dp, bottom = 8.dp),
    ) {
        Text(
            "Next up ${(segment?.departTime ?: item.arrive).take(5)}".trim(),
            style = Type.title,
            color = palette.now,
        )
        Text(
            idea?.name ?: "${segment?.fromName} → ${segment?.toName}",
            style = Type.title,
            color = palette.ink,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
    }
    IconAction(R.drawable.ic_navigation, if (segment != null) "To the station" else "Navigate") {
        if (segment != null) {
            context.open(stationLink(segment))
        } else if (idea != null) {
            context.open(directionsLink(idea.name, idea.at, idea.placeRef, item.hop?.mode))
        }
    }
    Spacer(Modifier.width(8.dp))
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
