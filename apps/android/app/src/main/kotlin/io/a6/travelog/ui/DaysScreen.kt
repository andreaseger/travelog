package io.a6.travelog.ui

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.relocation.BringIntoViewRequester
import androidx.compose.foundation.relocation.bringIntoViewRequester
import androidx.compose.foundation.selection.selectable
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import io.a6.travelog.R
import io.a6.travelog.data.DayPlan
import io.a6.travelog.data.Destination
import io.a6.travelog.data.Idea
import io.a6.travelog.data.Loaded
import io.a6.travelog.data.Paths
import io.a6.travelog.data.PlanItem
import io.a6.travelog.data.TripDay
import io.a6.travelog.rules.Around
import io.a6.travelog.rules.CITY_KM
import io.a6.travelog.rules.From
import io.a6.travelog.rules.LatLng
import io.a6.travelog.rules.around
import io.a6.travelog.rules.dayText
import io.a6.travelog.rules.destinationOf
import io.a6.travelog.rules.isVisit
import io.a6.travelog.rules.kmBetween
import io.a6.travelog.rules.metersBetween
import io.a6.travelog.rules.nextUp
import io.a6.travelog.rules.stopoversOn
import io.a6.travelog.rules.stopsAround
import io.a6.travelog.rules.stopsOn
import io.a6.travelog.rules.tonight
import io.a6.travelog.rules.weekdayText
import io.a6.travelog.rules.with
import kotlinx.coroutines.flow.drop
import kotlinx.serialization.builtins.ListSerializer

/** As far as a walk goes, for what is shown around a place. */
private const val WALK_M = 2500.0

/** From further away, such as from home, your distance to a place says nothing. */
private const val AREA_M = 300_000.0

/** The two lists of a day. */
enum class DayList { PLAN, NEARBY }

/** One day as the screen shows it. */
class DayView(
    val date: String,
    val answer: Loaded<DayPlan>,
    val here: List<Destination>,
    /** Whose Ideas are near: those, and on a day between two Stops both. */
    val around: List<Destination>,
    val next: PlanItem?,
    /** The Idea picked to look around at, instead of around the day. */
    val near: Idea?,
    /** Where distances count from. */
    val points: List<From>,
    /** What else is around, by distance. */
    val spots: List<Around>,
) {
    val plan = answer.value

    /** The key of its Visit, if it has one: what is added goes right after it. */
    val after get() = visits.find { it.entry?.idea?.id == near?.id }?.key
    val visits =
        plan
            ?.items
            .orEmpty()
            .filter { it.isVisit }

    /** The list it opens on: an empty day on what could fill it. The Stay you leave and come back to is no plan. */
    val opensOn =
        if (plan != null && plan.items.all { it.kind == "stay" } && here.isNotEmpty()) DayList.NEARBY else DayList.PLAN

    /** Its number on the map: only what is there has one. The same as on the web (`planMapData`). */
    fun numberOf(item: PlanItem) =
        visits
            .filter { it.entry?.idea?.at != null }
            .indexOfFirst { it.key == item.key }
            .takeIf { it >= 0 }
            ?.plus(1)

    /** An Idea as Nearby would list it, wherever it is; null for one that is on this day. */
    fun spotOf(idea: Idea) = around(listOf(idea), emptyList(), date, null, points, anywhere = true).firstOrNull()

    /** What distances count from, in words. */
    val nearestTo = if (points.size > 1) "the day's Visits" else points.firstOrNull()?.name
}

@Composable
private fun rememberDay(
    scope: TripScope,
    date: String,
    ideas: List<Idea>,
    you: LatLng?,
    nearId: String?,
): DayView {
    val trip = scope.trip
    val answer by scope.app.answer(Paths.day(scope.tripId, date), DayPlan.serializer(), DayPlan::with)
    val isToday = date == scope.now.date
    val next = answer.value?.takeIf { isToday }?.nextUp(scope.now.minutes)
    return remember(trip, date, answer, ideas, you, nearId, next) {
        val here = trip.stopsOn(date).mapNotNull(trip::destinationOf).distinct()
        val around = trip.stopsAround(date).mapNotNull(trip::destinationOf).distinct()
        val yours =
            you?.takeIf {
                isToday &&
                    (around.isEmpty() || around.any { it.at?.let { at -> metersBetween(you, at) < AREA_M } == true })
            }
        val visits =
            answer.value
                ?.items
                .orEmpty()
                .filter { it.isVisit }
        val near = ideas.find { it.id == nearId }

        fun point(item: PlanItem?) = item?.entry?.idea?.let { idea -> idea.at?.let { From(idea.name, it, idea.id) } }
        val stay =
            answer.value?.run { tonight() ?: items.firstNotNullOfOrNull { it.stay } }
        val goesOn = next?.takeIf { it.isVisit } ?: visits.firstOrNull { it.entry?.status == "planned" }
        // The place picked; today you, or without a position where the day goes on; any other day whatever is on it.
        val points =
            sequenceOf(
                listOfNotNull(near?.at?.let { From(near.name, it, near.id) }),
                if (isToday) {
                    listOfNotNull(yours?.let { From("you", it, YOU) } ?: point(goesOn))
                } else {
                    visits.filter { it.entry?.status != "skipped" }.mapNotNull(::point)
                },
                listOfNotNull(stay?.at?.let { From(stay.name, it, STAY + stay.id) }),
                listOfNotNull(
                    here.lastOrNull()?.let { city -> city.at?.let { From("the middle of ${city.name}", it) } },
                ),
            ).firstOrNull { it.isNotEmpty() }.orEmpty()
        val spots = around(ideas, around, date, yours, points, trip.stopoversOn(date)).filter { it.idea.id != near?.id }
        DayView(date, answer, here, around, next, near, points, spots)
    }
}

private const val YOU = "you"
private const val STAY = "stay:"

/** What the map was last asked to show, besides the day. A new one each time, so asking again moves it back. */
private class Look(
    val places: List<LatLng>,
)

/**
 * Every day of the Trip, to follow it and to plan it: the map, and over it a sheet with the day's plan and what
 * else is near. Opens on today. The same screen as Days on the web's phone.
 */
@Composable
fun DaysScreen(
    scope: TripScope,
    date: String,
    onDate: (String) -> Unit,
) {
    val trip = scope.trip
    val days = trip.days
    val isToday = date == scope.now.date
    val all by scope.app.answer(Paths.ideas(scope.tripId), ListSerializer(Idea.serializer()), List<Idea>::with)
    val ideas = all.value.orEmpty()
    val actions = rememberDayActions(scope, date)
    val planner = rememberIdeaPlanner(scope, date)
    val me = rememberMyLocation(wanted = isToday)

    // The sheet stays as it is from day to day; the rest belongs to one day.
    var height by rememberSaveable { mutableStateOf(SheetHeight.HALF) }
    var picked by rememberSaveable { mutableStateOf<DayList?>(null) }
    var selectedId by rememberSaveable(date) { mutableStateOf<String?>(null) }
    var nearId by rememberSaveable(date) { mutableStateOf<String?>(null) }
    var category by rememberSaveable(date) { mutableStateOf<String?>(null) }
    var look by remember(date) { mutableStateOf<Look?>(null) }
    var menu by rememberSaveable { mutableStateOf(false) }
    var choosing by rememberSaveable { mutableStateOf(false) }

    val day = rememberDay(scope, date, ideas, me.at, nearId)
    val (visits, spots) = day.visits to day.spots
    val list = picked ?: day.opensOn
    val selected = ideas.find { it.id == selectedId }

    // What was added from a gap has gone into it: back to the plan, to see it there.
    var visitsBefore by rememberSaveable(date, nearId) { mutableIntStateOf(visits.size) }
    LaunchedEffect(day.plan != null, visits.size, nearId) {
        if (day.plan == null) return@LaunchedEffect
        if (nearId != null && visits.size > visitsBefore) {
            nearId = null
            selectedId = null
            picked = DayList.PLAN
        }
        visitsBefore = visits.size
    }

    fun lookAt(places: List<LatLng?>) {
        look = Look(places.filterNotNull())
    }

    fun select(
        idea: String,
        fromList: Boolean = false,
    ) {
        selectedId = idea
        // The card stands over the lower half: bring the place into what is left of the map.
        if (fromList || height != SheetHeight.HALF) {
            lookAt(listOf(ideas.find { it.id == idea }?.at, day.points.singleOrNull()?.at))
        }
        height = SheetHeight.HALF
    }

    fun lookAround(idea: Idea) {
        val at = idea.at ?: return
        selectedId = null
        nearId = idea.id
        category = null
        picked = DayList.NEARBY
        height = SheetHeight.HALF
        val near =
            around(ideas, day.around, date, null, listOf(From(idea.name, at)), trip.stopoversOn(date))
                .filter { it.idea.id != idea.id && it.done == null && it.meters != null }
        // Out of town the next few are more than a walk away.
        lookAt(listOf(at) + near.filterIndexed { i, it -> i < 2 || (i < 5 && it.meters!! < WALK_M) }.map { it.idea.at })
    }

    fun locate() {
        me.ask()
        val close = spots.filter { it.done == null && (it.meters ?: WALK_M) < WALK_M }.take(5)
        lookAt(if (me.at == null) emptyList() else listOf(me.at) + close.map { it.idea.at })
        if (height == SheetHeight.FULL) height = SheetHeight.HALF
    }
    // Asked for the first time, it is here only a moment later.
    LaunchedEffect(me.at != null) { if (look?.places?.isEmpty() == true) locate() }

    fun lookAroundDay() {
        nearId = null
        look = null
    }
    BackHandler(selected != null || nearId != null) { if (selected != null) selectedId = null else lookAroundDay() }

    val index = days.indexOfFirst { it.date == date }.coerceAtLeast(0)
    val pager = rememberPagerState(index) { days.size }
    val lists = rememberSaveableStateHolder()
    val pick by rememberUpdatedState(onDate)
    LaunchedEffect(index) { if (pager.currentPage != index) pager.scrollToPage(index) }
    LaunchedEffect(pager, days) {
        snapshotFlow { pager.settledPage }.drop(1).collect { page -> days.getOrNull(page)?.let { pick(it.date) } }
    }

    val city = trip.destinationOf(trip.stopsOn(date).lastOrNull())
    val layers = rememberMapLayers(scope, city?.id)
    val nextUp = day.next?.takeIf { height == SheetHeight.PEEK && selected == null && list == DayList.PLAN }
    val shownDay = if (isToday) "Today" else dayText(date)
    Column(Modifier.fillMaxSize()) {
        TopBar(scope.app, "$shownDay · ${city?.name ?: trip.trip.homeName}") {
            IconAction(R.drawable.ic_calendar_month, "All days") { choosing = true }
            IconAction(R.drawable.ic_more_horiz, "More for ${dayText(date)}") { menu = true }
        }
        DayRow(days, date, scope.now.date, onDate)
        Line()
        MapSheet(
            height,
            { height = it },
            map = {
                DayMap(
                    scope,
                    layers.ground,
                    day,
                    // The one picked and the one to look around at show whatever is filtered.
                    (
                        listOfNotNull(selected, day.near).mapNotNull(day::spotOf) +
                            spots.filter {
                                category == null || list == DayList.PLAN || it.idea.category == category
                            }
                    ).distinctBy { it.idea.id },
                    names = list == DayList.NEARBY,
                    you = me.at.takeIf { isToday },
                    selectedId,
                    look,
                    onSelect = { id ->
                        when {
                            id == null -> {
                                selectedId = null
                            }

                            id.startsWith(STAY) -> {
                                day.plan
                                    ?.items
                                    ?.find { STAY + it.stay?.id == id }
                                    ?.let(actions::open)
                            }

                            else -> {
                                select(id)
                            }
                        }
                    },
                )
                Column(Modifier.align(Alignment.TopEnd).padding(12.dp), Arrangement.spacedBy(8.dp)) {
                    LayersButton(scope.app, layers.hint)
                    if (isToday) {
                        MapButton(
                            R.drawable.ic_my_location,
                            "Show where I am",
                            tint = if (me.at != null) palette.now else palette.ink,
                            onClick = ::locate,
                        )
                    }
                }
            },
            head = {
                when {
                    nextUp != null -> {
                        NextUpLine(nextUp) { height = SheetHeight.HALF }
                    }

                    selected != null -> {
                        Heading(selected.name, Modifier.weight(1f).padding(start = Side, top = 4.dp, bottom = 8.dp))
                        IconAction(R.drawable.ic_close, "Close") { selectedId = null }
                    }

                    else -> {
                        Lists(day, list) {
                            picked = it
                            if (height == SheetHeight.PEEK) height = SheetHeight.HALF
                        }
                        Spacer(Modifier.weight(1f))
                        IconAction(R.drawable.ic_add, "Add a place to $shownDay") {
                            scope.pages.open(Page.Search(date = date, after = day.after))
                        }
                        Spacer(Modifier.width(8.dp))
                    }
                }
            },
            Modifier.weight(1f).fillMaxWidth(),
        ) {
            if (nextUp != null) return@MapSheet
            if (selected != null) {
                PlaceCard(scope, day, selected, actions, planner) { lookAround(selected) }
                return@MapSheet
            }
            HorizontalPager(pager, Modifier.fillMaxSize(), key = { days[it].date }) { page ->
                val on = days[page].date
                val shown = if (on == date) day else rememberDay(scope, on, ideas, me.at, null)
                val which = picked ?: shown.opensOn
                // Each list keeps its place while a card or the other list is in front of it.
                lists.SaveableStateProvider("$on $which ${shown.near?.id}") {
                    if (which == DayList.NEARBY) {
                        NearbyList(
                            scope,
                            shown,
                            category.takeIf { on == date },
                            onCategory = { category = it },
                            onAround = ::lookAroundDay,
                            onSelect = { select(it, fromList = true) },
                        ) { planner.plan(it.idea, on, it.planned, shown.after) }
                    } else {
                        PlanList(
                            scope,
                            shown,
                            large = height == SheetHeight.FULL,
                            onSelect = { select(it, fromList = true) },
                            onLookAround = { id -> ideas.find { it.id == id }?.let(::lookAround) },
                            onNearby = { picked = DayList.NEARBY },
                        )
                    }
                }
            }
        }
    }
    day.plan?.let { actions.Overlays(it) }
    planner.Overlays()
    val picture = rememberDayPicture(scope, day)
    picture.Overlays()
    if (menu) DaySheet(scope, date, picture) { menu = false }
    if (choosing) {
        AllDays(scope, date, { choosing = false }) {
            choosing = false
            onDate(it)
        }
    }
}

/** The day on the map: its Visits in order, the Stay, you, and what else is around. */
@Composable
private fun DayMap(
    scope: TripScope,
    ground: MapGround?,
    day: DayView,
    spots: List<Around>,
    /** Whether the Ideas say their name; on the day's plan they only show where there is more. */
    names: Boolean,
    you: LatLng?,
    selected: String?,
    look: Look?,
    onSelect: (String?) -> Unit,
) {
    val items = day.plan?.items.orEmpty()
    val stays = items.mapNotNull { it.stay }.distinctBy { it.id }
    val markers =
        spots.mapNotNull { spot ->
            spot.idea.at?.let {
                val name = if (names) spot.idea.name else ""
                Marker(spot.idea.id, it, if (spot.done != null) Pin.DONE else spot.idea.pin, name)
            }
        } +
            day.visits.mapNotNull { item ->
                val entry = item.entry
                val idea = entry?.idea
                val at = idea?.at ?: return@mapNotNull null
                val pin =
                    when {
                        entry.status != "planned" -> Pin.DONE
                        item.key == day.next?.key -> Pin.NEXT
                        else -> Pin.PLANNED
                    }
                Marker(idea.id, at, pin, idea.name, day.numberOf(item).takeIf { pin != Pin.DONE })
            } +
            stays.mapNotNull { stay ->
                stay.at?.let {
                    Marker(
                        STAY + stay.id,
                        it,
                        if (stay.bookingStatus == "booked") Pin.STAY else Pin.OPEN_STAY,
                        stay.name,
                    )
                }
            } +
            listOfNotNull(you?.let { Marker(YOU, it, Pin.YOU) })

    // A Travel Day to come is about where you arrive; the way there is on the Route.
    val arrived =
        if (day.date > scope.now.date) items.indexOfLast { it.kind in listOf("segment", "arrival", "ride") } else -1
    val path =
        items
            .drop(arrived + 1)
            .filter { it.entry?.status != "skipped" }
            .mapNotNull { it.entry?.idea?.at ?: it.stay?.at }
    val middle = day.here.lastOrNull()?.at
    val fit =
        look?.places?.ifEmpty { null }
            ?: path.ifEmpty { null }
            ?: spots.mapNotNull { it.idea.at }.filter { kmBetween(it, middle) <= CITY_KM }.ifEmpty { null }
            ?: day.here.mapNotNull { it.at }
    TripMap(
        ground = ground,
        markers = markers,
        path = if (day.visits.isEmpty()) emptyList() else path,
        selected = selected,
        fit = fit,
        fitKey = listOf(day.date, look, day.plan != null),
        onSelect = onSelect,
        modifier = Modifier.fillMaxSize(),
    )
}

@Composable
private fun RowScope.Lists(
    day: DayView,
    shown: DayList,
    onPick: (DayList) -> Unit,
) {
    val open = day.visits.count { it.entry?.status == "planned" }
    Spacer(Modifier.width(8.dp))
    Choice(if (day.plan == null) "Plan" else "Plan · $open", shown == DayList.PLAN) { onPick(DayList.PLAN) }
    Choice("Nearby · ${day.spots.count { it.done == null }}", shown == DayList.NEARBY) { onPick(DayList.NEARBY) }
}

@Composable
private fun Choice(
    text: String,
    selected: Boolean,
    onClick: () -> Unit,
) = Column(
    Modifier
        .width(IntrinsicSize.Max)
        .selectable(selected, role = Role.Tab, onClick = onClick)
        .padding(horizontal = 12.dp),
) {
    Box(Modifier.height(46.dp), Alignment.Center) {
        Text(
            text,
            style = Type.body,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            fontWeight = if (selected) FontWeight.SemiBold else null,
            color = if (selected) palette.ink else palette.muted,
        )
    }
    Box(Modifier.height(2.dp).fillMaxWidth().background(if (selected) palette.ink else palette.ground))
}

/** Every day of the Trip in one row, the one shown in view. */
@Composable
private fun DayRow(
    days: List<TripDay>,
    selected: String,
    today: String,
    onSelect: (String) -> Unit,
) {
    val index = days.indexOfFirst { it.date == selected }.coerceAtLeast(0)
    val list = rememberLazyListState((index - 1).coerceAtLeast(0))
    LaunchedEffect(index) { list.animateScrollToItem((index - 1).coerceAtLeast(0)) }
    LazyRow(Modifier.fillMaxWidth().padding(horizontal = 12.dp), list) {
        items(days, key = { it.date }) { day ->
            val date = day.date
            val said =
                (if (date == today) "Today, " else "") + "Day ${day.dayNumber} · ${dayText(date)}" +
                    day.title?.let { " · $it" }.orEmpty()
            val isSelected = date == selected
            Column(
                Modifier
                    .selectable(isSelected, role = Role.Tab) { onSelect(date) }
                    .clearAndSetSemantics {
                        contentDescription = said
                        role = Role.Tab
                        this.selected = isSelected
                        onClick {
                            onSelect(date)
                            true
                        }
                    }.padding(horizontal = 10.dp),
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

/** All days by Stop, to go far at once. */
@Composable
private fun AllDays(
    scope: TripScope,
    shown: String,
    onClose: () -> Unit,
    onPick: (String) -> Unit,
) = Sheet(onClose) {
    val trip = scope.trip
    // A long Trip opens where you are in it.
    val here = remember { BringIntoViewRequester() }
    LaunchedEffect(Unit) {
        // Once it is laid out.
        withFrameNanos {}
        here.bringIntoView()
    }

    fun placeOn(date: String) = trip.destinationOf(trip.stopsOn(date).lastOrNull())?.name ?: trip.trip.homeName
    Heading("All days", Modifier.padding(horizontal = Side).padding(bottom = 8.dp))
    trip.days.forEachIndexed { i, day ->
        val place = placeOn(day.date)
        if (i == 0 || place != placeOn(trip.days[i - 1].date)) {
            Quiet(place, Modifier.padding(start = Side, top = 16.dp, bottom = 4.dp))
        }
        Column(if (day.date == shown) Modifier.bringIntoViewRequester(here) else Modifier) {
            ListRow(
                dayText(day.date),
                meta = metaOf(day),
                faded = day.date < scope.now.date,
                trailing = {
                    if (day.date == scope.now.date) {
                        Text("Today", Modifier.padding(end = 12.dp), palette.now, style = Type.small)
                    } else if (day.date == shown) {
                        Symbol(R.drawable.ic_check, label = "Shown", modifier = Modifier.padding(12.dp))
                    }
                },
                onClick = { onPick(day.date) },
            )
        }
    }
}
