package io.a6.travelog.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.BasicText
import androidx.compose.foundation.text.TextAutoSize
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.SheetValue
import androidx.compose.material3.Text
import androidx.compose.material3.rememberBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.intl.LocaleList
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import io.a6.travelog.R
import io.a6.travelog.data.DayPlan
import io.a6.travelog.data.Place
import io.a6.travelog.data.PlaceHours
import io.a6.travelog.data.PlanItem
import io.a6.travelog.data.Write
import io.a6.travelog.rules.HOURS_UNKNOWN
import io.a6.travelog.rules.dayText
import io.a6.travelog.rules.destinationOf
import io.a6.travelog.rules.driverLine
import io.a6.travelog.rules.isClosedOn
import io.a6.travelog.rules.languageAt
import io.a6.travelog.rules.moved
import io.a6.travelog.rules.shownLocalName
import io.a6.travelog.rules.stopsOn
import io.a6.travelog.rules.textAt
import java.util.UUID

fun newKey() = UUID.randomUUID().toString()

fun TripScope.languageOf(
    place: Place,
    city: String? = null,
) = languageAt(trip, place.at, place.destinationId, city)

/** As the Trip shows local names; Show driver has them always. */
fun TripScope.localName(
    place: Place?,
    city: String? = null,
) = place?.let { shownLocalName(it.localName, it.localNameHidden, languageOf(it, city), trip.trip.localNames) }

/** What can be done with the lines of a day, and the sheets for it. */
class DayActions(
    internal var scope: TripScope,
    private val date: String,
) {
    private var opened by mutableStateOf<String?>(null)
    private var moving by mutableStateOf<String?>(null)
    private var editing by mutableStateOf<String?>(null)
    private var driver by mutableStateOf<Place?>(null)

    fun open(item: PlanItem) {
        opened = item.key
    }

    fun showDriver(place: Place) {
        driver = place
    }

    fun setStatus(
        item: PlanItem,
        status: String,
    ) {
        val entry = item.entry ?: return
        scope.app.write(Write.SetStatus(newKey(), scope.tripId, date, entry.id, nameOf(item), status))
    }

    private fun nameOf(item: PlanItem) = item.entry?.idea?.name ?: "Note"

    fun reorder(ids: List<String>) = scope.app.write(Write.Reorder(newKey(), scope.tripId, date, ids))

    private fun moveTo(
        plan: DayPlan,
        item: PlanItem,
        to: String,
    ) {
        val entry = item.entry ?: return
        val order = plan.items.map { it.key }
        scope.app.write(Write.MoveVisit(newKey(), scope.tripId, date, to, entry))
        scope.app.say("${nameOf(item)} moved to ${dayText(to)}") {
            scope.app.write(
                Write.MoveVisit(newKey(), scope.tripId, to, date, entry),
                Write.Reorder(newKey(), scope.tripId, date, order),
            )
        }
    }

    private fun remove(
        plan: DayPlan,
        item: PlanItem,
    ) {
        val entry = item.entry ?: return
        val idea = entry.idea
        val order = plan.items.map { it.key }
        scope.app.write(Write.RemoveVisit(newKey(), scope.tripId, date, entry.id, nameOf(item)))
        scope.app.say(if (idea != null) "${idea.name} is back with the Ideas" else "Note deleted") {
            // A new one like it: the server has forgotten the old one.
            val id = newKey()
            val back =
                if (idea != null) {
                    Write.AddVisit(newKey(), scope.tripId, date, id, idea, like = entry)
                } else {
                    Write.AddNote(newKey(), scope.tripId, date, entry.copy(id = id))
                }
            val status = Write.SetStatus(newKey(), scope.tripId, date, id, nameOf(item), entry.status)
            val ids = order.map { if (it == entry.id) id else it }
            scope.app.write(
                *listOfNotNull(
                    back,
                    status.takeIf { idea != null && entry.status != "planned" },
                    Write.Reorder(newKey(), scope.tripId, date, ids),
                ).toTypedArray(),
            )
        }
    }

    @Composable
    fun Overlays(plan: DayPlan) {
        plan.items.find { it.key == opened }?.let { item ->
            Sheet({ opened = null }) { ItemSheet(plan, item) }
        }
        plan.items.find { it.key == moving }?.let { item ->
            Sheet({ moving = null }) {
                Heading("Move ${nameOf(item)} to", Modifier.padding(horizontal = Side).padding(bottom = 8.dp))
                DayChoice(scope, date, hours = item.entry?.idea?.hours) {
                    moving = null
                    moveTo(plan, item, it)
                }
            }
        }
        plan.items.find { it.key == editing }?.let { item ->
            Sheet({ editing = null }) {
                EntryTimes(item, hasHop = plan.items.firstOrNull()?.key != item.key) { after ->
                    val before = item.entry
                    if (before != null && after != before) {
                        scope.app.write(Write.EditEntry(newKey(), scope.tripId, date, before, after))
                    }
                }
            }
        }
        driver?.let { ShowDriver(it, scope.languageOf(it)) { driver = null } }
    }

    @Composable
    private fun ItemSheet(
        plan: DayPlan,
        item: PlanItem,
    ) {
        val context = LocalContext.current
        val segment = item.segment
        val stay = item.stay
        val entry = item.entry

        @Composable
        fun Do(
            icon: Int,
            text: String,
            action: () -> Unit,
        ) = ListRow(text, leading = { Symbol(icon) }, onClick = {
            opened = null
            action()
        })

        Column(Modifier.padding(horizontal = Side)) {
            when {
                segment != null -> {
                    Heading("${segment.fromName} → ${segment.toName}")
                    Quiet(segmentText(segment))
                    SegmentFacts(segment)
                    if (segment.notes.isNotBlank()) Notes(segment.notes, Modifier.padding(vertical = 8.dp))
                }

                stay != null -> {
                    StayText(stay)
                }

                entry?.idea != null -> {
                    IdeaText(scope, entry.idea, date = date)
                    item.hoursProblem?.takeIf { entry.status == "planned" }?.let { Problem(it) }
                }

                else -> {
                    Notes(entry?.note.orEmpty(), Modifier.padding(bottom = 8.dp))
                }
            }
        }
        when {
            segment != null -> DocumentRows(scope, "legOption", scope.trip.optionOf(segment.id))
            stay != null -> DocumentRows(scope, "stay", stay.id)
            entry?.idea != null -> DocumentRows(scope, "idea", entry.idea.id)
        }
        when {
            segment != null -> {
                Do(R.drawable.ic_navigation, "To the station") {
                    context.open(stationLink(segment))
                }
            }

            stay != null -> {
                Do(R.drawable.ic_navigation, "Navigate") {
                    context.open(directionsLink(stay.name, stay.at, stay.placeRef))
                }
            }

            entry != null -> {
                entry.idea?.let { idea ->
                    Do(R.drawable.ic_navigation, "Navigate") {
                        context.open(directionsLink(idea.name, idea.at, idea.placeRef, item.hop?.mode))
                    }
                    Do(R.drawable.ic_open_in_new, "Open in Google Maps") {
                        context.open(placeLink(idea.name, idea.at, idea.placeRef))
                    }
                    Do(R.drawable.ic_local_taxi, "Show driver") { showDriver(idea) }
                    Do(R.drawable.ic_edit, "Edit the Idea") { scope.pages.open(Page.EditIdea(idea.id)) }
                }
                if (entry.idea == null) {
                    Do(R.drawable.ic_edit, "Edit the note") { scope.pages.open(Page.Note(date, entry.id)) }
                }
                VisitRows(plan, item)
            }
        }
    }

    /** What changes a Visit or note on its day. */
    @Composable
    fun VisitRows(
        plan: DayPlan,
        item: PlanItem,
    ) {
        val entry = item.entry ?: return

        @Composable
        fun Do(
            icon: Int,
            text: String,
            action: () -> Unit,
        ) = ListRow(text, leading = { Symbol(icon) }, onClick = {
            opened = null
            action()
        })
        Do(R.drawable.ic_lock, "Times and the way here".takeIf { entry.idea != null } ?: "Time") {
            editing = item.key
        }
        val (up, down) = plan.moved(item.key, -1) to plan.moved(item.key, 1)
        if (up != null || down != null) {
            Row(Modifier.padding(horizontal = 12.dp), verticalAlignment = Alignment.CenterVertically) {
                // Stays open, to go more than one place.
                up?.let { Action("Move up", weight = Weight.TEXT) { reorder(it) } }
                down?.let { Action("Move down", weight = Weight.TEXT) { reorder(it) } }
                Quiet("or hold it in the list and drag", Modifier.padding(start = 8.dp))
            }
        }
        Do(R.drawable.ic_event_repeat, "Move to another day") { moving = item.key }
        if (entry.idea != null) {
            if (entry.status == "planned") {
                Do(R.drawable.ic_chevron_right, "Skip") { setStatus(item, "skipped") }
            } else {
                Do(R.drawable.ic_today, "Plan again") { setStatus(item, "planned") }
            }
        }
        Do(R.drawable.ic_close, if (entry.idea != null) "Take off this day" else "Delete the note") {
            remove(plan, item)
        }
    }
}

@Composable
fun rememberDayActions(
    scope: TripScope,
    date: String,
): DayActions =
    // Keeps what is open while the clock and the Trip move on.
    remember(scope.tripId, date) { DayActions(scope, date) }.apply { this.scope = scope }

@Composable
fun StayText(stay: io.a6.travelog.data.Stay) {
    Heading(stay.name)
    StayFacts(stay)
    if (stay.notes.isNotBlank()) Notes(stay.notes, Modifier.padding(vertical = 12.dp))
}

@Composable
fun IdeaText(
    scope: TripScope,
    idea: Place,
    city: String? = null,
    /** The day it is about, for the opening hours; today when there is none. */
    date: String? = null,
    /** Not where its name stands above already. */
    titled: Boolean = true,
) {
    if (titled) Heading(idea.name)
    scope.localName(idea, city)?.let { Text(it, style = Type.body, color = palette.muted) }
    if (!idea.address.isNullOrBlank()) Quiet(idea.address)
    HoursText(scope, idea, date)
    if (idea.notes.isNotBlank()) Notes(idea.notes, Modifier.padding(vertical = 8.dp))
    for (link in idea.links) Notes(link)
    if (idea.placeRef?.startsWith("wikivoyage:") == true) GuideOf(scope.app, idea.placeRef, hours = idea.hours == null)
}

/** The opening hours in full: the day shown, the usual week, and where they are from. */
@Composable
private fun HoursText(
    scope: TripScope,
    idea: Place,
    date: String?,
) {
    val hours = idea.hours
    // An older server only says a travel guide's hours with the rest of its words (GuideOf).
    if (hours == null && (idea.placeRef == null || idea.placeRef.startsWith("wikivoyage:"))) return
    val underWay = scope.now.date in scope.trip.trip.startDate..scope.trip.trip.endDate
    val day = date ?: scope.now.date.takeIf { underWay }
    Column(Modifier.padding(vertical = 8.dp)) {
        if (hours == null) {
            Quiet(HOURS_UNKNOWN)
        } else {
            if (day != null && hours.week != null) {
                Text(hours.textAt(day, scope.now), style = Type.small, fontWeight = FontWeight.SemiBold)
            }
            for (line in hours.text) Text(line, style = Type.small, color = palette.ink)
            val source =
                when (idea.placeRef?.substringBefore(':')) {
                    "osm" -> "OpenStreetMap"
                    "wikivoyage" -> "Wikivoyage"
                    else -> "Google"
                }
            Quiet("From $source, checked ${dayText(hours.checked)}. Hours can be out of date.")
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun Sheet(
    onClose: () -> Unit,
    content: @Composable () -> Unit,
) = ModalBottomSheet(
    onClose,
    sheetState = rememberBottomSheetState(SheetValue.Hidden, setOf(SheetValue.Hidden, SheetValue.Expanded)),
    containerColor = palette.ground,
    tonalElevation = 0.dp,
) { Column(Modifier.verticalScroll(rememberScrollState()).padding(bottom = 16.dp)) { content() } }

/** The days of the Stop or Stops around a date, then the rest of the Trip. */
@Composable
fun DayChoice(
    scope: TripScope,
    without: String,
    around: String = without,
    /** Of the place that goes on a day: the days it is closed on say so. */
    hours: PlaceHours? = null,
    onPick: (String) -> Unit,
) {
    val trip = scope.trip
    val here = trip.stopsOn(around)
    val (near, far) =
        trip.days
            .filter { it.date != without && it.date >= minOf(scope.now.date, trip.trip.endDate) }
            .partition { day -> here.any { day.date in it.arriveDate..it.departDate } }
    for (day in near + far) {
        val stop = trip.stopsOn(day.date).lastOrNull()
        val visits =
            if (day.visits == 0) {
                "nothing planned"
            } else {
                io.a6.travelog.rules
                    .plural(day.visits, "Visit")
            }
        ListRow(
            dayText(day.date),
            meta =
                listOfNotNull(day.title, trip.destinationOf(stop)?.name ?: trip.trip.homeName, visits)
                    .joinToString(" · ") +
                    if (hours.isClosedOn(day.date)) " · closed" else "",
            onClick = { onPick(day.date) },
        )
    }
}

/** The whole screen for somebody there to read: the local name as large as it fits. */
@Composable
fun ShowDriver(
    place: Place,
    lang: String?,
    onClose: () -> Unit,
) = Dialog(onClose, DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false)) {
    val p = palette
    val ink = Type.body.copy(p.ink)
    // Chinese and Japanese draw some characters differently.
    val there = ink.copy(localeList = lang?.let(::LocaleList))
    Column(
        Modifier
            .fillMaxSize()
            .background(p.ground)
            .safeDrawingPadding()
            .padding(Side),
        Arrangement.spacedBy(16.dp),
    ) {
        IconAction(R.drawable.ic_close, "Close", Modifier.align(Alignment.End), onClick = onClose)
        BasicText(
            place.localName ?: place.name,
            Modifier.weight(1f).fillMaxWidth(),
            there.copy(fontWeight = FontWeight.SemiBold, lineHeight = 1.15.em),
            autoSize = TextAutoSize.StepBased(28.sp, 160.sp, 4.sp),
        )
        if (!place.address.isNullOrBlank()) {
            Text(
                place.address,
                style = there.copy(fontSize = 22.sp, lineHeight = 30.sp),
            )
        }
        Text(driverLine(lang), style = there.copy(fontSize = 22.sp, lineHeight = 30.sp))
        Quiet(place.name, Modifier.navigationBarsPadding())
    }
}

private val Double.em get() =
    androidx.compose.ui.unit
        .TextUnit(toFloat(), androidx.compose.ui.unit.TextUnitType.Em)
