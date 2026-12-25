package io.a6.travelog.ui

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.location.LocationRequest
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts.RequestMultiplePermissions
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.positionInWindow
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.LifecycleStartEffect
import io.a6.travelog.R
import io.a6.travelog.data.DayPlan
import io.a6.travelog.data.Idea
import io.a6.travelog.data.Paths
import io.a6.travelog.rules.Around
import io.a6.travelog.rules.LatLng
import io.a6.travelog.rules.around
import io.a6.travelog.rules.dayText
import io.a6.travelog.rules.destinationOf
import io.a6.travelog.rules.distanceText
import io.a6.travelog.rules.durationText
import io.a6.travelog.rules.isVisit
import io.a6.travelog.rules.metersBetween
import io.a6.travelog.rules.nextUp
import io.a6.travelog.rules.stopsOn
import io.a6.travelog.rules.textAt
import io.a6.travelog.rules.weekdayText
import io.a6.travelog.rules.with
import kotlinx.serialization.builtins.ListSerializer

/** What is around you: the day's Visits in order, and every other Idea by distance, to change plans on the spot. */
@Composable
fun OutScreen(
    scope: TripScope,
    date: String,
) {
    val trip = scope.trip
    val context = LocalContext.current
    val plan by scope.app.answer(Paths.day(scope.tripId, date), DayPlan.serializer(), DayPlan::with)
    val all by scope.app.answer(Paths.ideas(scope.tripId), ListSerializer(Idea.serializer()), List<Idea>::with)
    val ideas = all.value.orEmpty()
    val actions = rememberDayActions(scope, date)
    val planner = rememberIdeaPlanner(scope, date)

    var asked by rememberSaveable { mutableStateOf(context.mayLocate()) }
    val you = rememberLocation(asked)
    val permission =
        rememberLauncherForActivityResult(RequestMultiplePermissions()) { granted -> asked = granted.any { it.value } }

    val here = remember(trip, date) { trip.stopsOn(date).mapNotNull(trip::destinationOf).distinct() }
    val visits =
        plan.value
            ?.items
            .orEmpty()
            .filter { it.isVisit }
    val stay = plan.value?.items?.firstNotNullOfOrNull { it.stay }
    val next = plan.value?.takeIf { date == scope.now.date }?.nextUp(scope.now.minutes)
    // From home, 8000 km away, a distance says nothing.
    val inTheArea = you != null && here.mapNotNull { it.at }.all { metersBetween(you, it) < AREA_M }
    // Distances count from you; without a position in the area from where the day goes on.
    val origin: Pair<String, LatLng>? =
        you?.takeIf { inTheArea }?.let { "you" to it }
            ?: (
                next ?: visits.firstOrNull {
                    it.entry?.status == "planned"
                }
            )?.entry?.idea?.let { idea -> idea.at?.let { idea.name to it } }
            ?: stay?.let { s -> s.at?.let { s.name to it } }
            ?: here.lastOrNull()?.let { d -> d.at?.let { "the middle of ${d.name}" to it } }
    val spots = remember(ideas, here, date, you, origin) { around(ideas, here, date, you, origin?.second) }

    var nearby by rememberSaveable(date) { mutableStateOf<Boolean?>(null) }
    // An empty day opens on what could fill it.
    val showNearby = nearby ?: (plan.value != null && visits.isEmpty())
    var selectedId by rememberSaveable { mutableStateOf<String?>(null) }
    val selected = ideas.find { it.id == selectedId }
    var look by remember { mutableIntStateOf(0) }
    BackHandler(selected != null) { selectedId = null }

    val markers =
        spots.mapNotNull { spot ->
            spot.idea.at?.let {
                Marker(spot.idea.id, it, if (spot.done != null) Pin.DONE else Pin.IDEA, spot.idea.name)
            }
        } +
            visits.mapIndexedNotNull { i, item ->
                val entry = item.entry
                val idea = entry?.idea
                val at = idea?.at ?: return@mapIndexedNotNull null
                val pin =
                    when {
                        entry.status != "planned" -> Pin.DONE
                        item.key == next?.key -> Pin.NEXT
                        else -> Pin.PLANNED
                    }
                Marker(idea.id, at, pin, idea.name, (i + 1).takeIf { pin != Pin.DONE })
            } +
            listOfNotNull(
                stay?.at?.let {
                    Marker("stay", it, if (stay.bookingStatus == "booked") Pin.STAY else Pin.OPEN_STAY, stay.name)
                },
                you?.let { Marker("you", it, Pin.YOU) },
            )
    val path = visits.filter { it.entry?.status != "skipped" }.mapNotNull { it.entry?.idea?.at }
    val route = listOfNotNull(stay?.at) + path + listOfNotNull(stay?.at)
    val day = (path + listOfNotNull(stay?.at)).ifEmpty { here.mapNotNull { it.at } }
    val fit =
        when {
            look > 0 && you != null -> {
                listOf(you) +
                    spots
                        .filter { it.done == null }
                        .take(5)
                        .mapNotNull { it.idea.at }
                        .filter { metersBetween(you, it) < WALK_M }
            }

            else -> {
                day
            }
        }
    Column(Modifier.fillMaxSize()) {
        TopBar(
            scope.app,
            "${if (date == scope.now.date) "Today" else dayText(date)} · ${here.lastOrNull()?.name ?: trip.trip.homeName}",
        ) { IconAction(R.drawable.ic_add, "Add to ${dayText(date)}") { scope.pages.open(Page.Search(date = date)) } }
        // Half open on a table, the map stands on the upper half and the list lies on the lower one.
        val fold = rememberFold()
        var top by remember { mutableFloatStateOf(0f) }
        val density = LocalDensity.current
        val above = fold?.let { with(density) { (it.top - top).toDp() } }?.takeIf { it > 0.dp }
        Box(
            Modifier
                .onGloballyPositioned { top = it.positionInWindow().y }
                .then(if (above == null) Modifier.weight(1f) else Modifier.height(above)),
        ) {
            TripMap(
                markers = markers,
                path = if (path.isEmpty()) emptyList() else route,
                selected = selectedId,
                fit = fit,
                fitKey = listOf(date, look, look > 0 && you != null, plan.value != null),
                onSelect = { id ->
                    if (id ==
                        "stay"
                    ) {
                        plan.value
                            ?.items
                            ?.find { it.stay != null }
                            ?.let(actions::open)
                    } else {
                        selectedId = id
                    }
                },
                modifier = Modifier.fillMaxSize(),
            )
            IconAction(
                R.drawable.ic_my_location,
                "Show where I am",
                Modifier
                    .align(Alignment.BottomEnd)
                    .padding(12.dp)
                    .background(palette.ground)
                    .border(1.dp, palette.line),
                tint = if (you != null) palette.now else palette.ink,
            ) {
                if (context.mayLocate()) {
                    asked = true
                    look++
                } else {
                    look++
                    permission
                        .launch(
                            arrayOf(
                                Manifest.permission.ACCESS_FINE_LOCATION,
                                Manifest.permission.ACCESS_COARSE_LOCATION,
                            ),
                        )
                }
            }
        }
        if (above == null) Line() else Box(Modifier.height(with(density) { fold.height().toDp() }))
        Column(Modifier.weight(1f)) {
            if (selected != null) {
                val item = visits.find { it.entry?.idea?.id == selected.id }
                val spot = spots.find { it.idea.id == selected.id }
                Column(Modifier.verticalScroll(rememberScrollState())) {
                    Column(Modifier.padding(horizontal = Side)) {
                        Row(verticalAlignment = Alignment.Top) {
                            Column(Modifier.weight(1f).padding(top = 12.dp)) {
                                IdeaText(scope, selected.place, selected.city?.lang, date)
                            }
                            IconAction(R.drawable.ic_close, "Close") { selectedId = null }
                        }
                        val at = selected.at
                        Quiet(
                            listOfNotNull(
                                if (origin != null && at != null &&
                                    origin.second != at
                                ) {
                                    "${distanceText(metersBetween(origin.second, at))} from ${origin.first}"
                                } else {
                                    null
                                },
                                durationText(selected.durationMin),
                                spot?.planned?.let { "on ${dayText(it.date)}" },
                            ).joinToString(" · "),
                        )
                        item?.hoursProblem?.takeIf { item.entry?.status == "planned" }?.let { Problem(it) }
                        Row(Modifier.padding(vertical = 12.dp), Arrangement.spacedBy(8.dp)) {
                            Action("Navigate", Modifier.weight(1f), Weight.PRIMARY) {
                                context.open(directionsLink(selected.name, selected.at, selected.placeRef))
                            }
                            Action("Show driver") { actions.showDriver(selected.place) }
                        }
                        if (item != null) {
                            val done = item.entry?.status == "done"
                            Action(if (done) "Not done" else "Done", Modifier.fillMaxWidth()) {
                                actions.setStatus(item, if (done) "planned" else "done")
                            }
                        } else {
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                val icon = if (spot?.planned == null) R.drawable.ic_add else R.drawable.ic_event_repeat
                                Action(dayLabel(date, scope), Modifier.weight(1f), icon = icon) {
                                    planner.plan(selected, date, spot?.planned)
                                }
                                Action("Another day", Modifier.weight(1f)) { planner.choose(selected) }
                            }
                        }
                        Row {
                            Action("Open in Google Maps", weight = Weight.TEXT) {
                                context.open(placeLink(selected.name, selected.at, selected.placeRef))
                            }
                            Action("Edit", weight = Weight.TEXT) { scope.pages.open(Page.EditIdea(selected.id)) }
                        }
                    }
                    DocumentRows(scope, "idea", selected.id)
                }
                return@Column
            }
            Row(Modifier.padding(horizontal = 8.dp)) {
                Choice("Day Plan · ${visits.count { it.entry?.status == "planned" }}", !showNearby) { nearby = false }
                Choice("Nearby · ${spots.count { it.done == null }}", showNearby) { nearby = true }
            }
            Line()
            LazyColumn(Modifier.fillMaxSize()) {
                if (showNearby) {
                    items(spots, key = { it.idea.id }) { spot ->
                        SpotRow(scope, spot, date, { selectedId = spot.idea.id }) {
                            planner.plan(spot.idea, date, spot.planned)
                        }
                    }
                    item("from") {
                        Quiet(
                            when {
                                spots.isEmpty() -> "No other Ideas around here."
                                origin != null -> "Nearest to ${origin.first} first"
                                else -> ""
                            },
                            Modifier.padding(Side),
                        )
                    }
                } else {
                    items(visits, key = { it.key }) { item ->
                        val entry = item.entry
                        val idea = entry?.idea ?: return@items
                        ListRow(
                            placeName("${visits.indexOf(item) + 1}. ${idea.name}", scope.localName(idea)),
                            meta =
                                listOfNotNull(
                                    item.arrive.take(5).ifEmpty { null },
                                    durationText(entry.durationMin ?: idea.durationMin),
                                    idea.hours
                                        .textAt(date, scope.now)
                                        .takeIf { entry.status == "planned" && item.hoursProblem == null },
                                ).joinToString(" · "),
                            problem = item.hoursProblem.takeIf { entry.status == "planned" },
                            faded = entry.status != "planned",
                            trailing = {
                                if (entry.status != "skipped") {
                                    DoneBox(idea.name, entry.status == "done") {
                                        actions.setStatus(item, if (it) "done" else "planned")
                                    }
                                }
                            },
                            onClick = { selectedId = idea.id },
                        )
                    }
                    if (visits.isEmpty()) {
                        item("none") {
                            Quiet("Nothing planned for this day yet.", Modifier.padding(Side))
                        }
                    }
                }
            }
        }
    }
    plan.value?.let { actions.Overlays(it) }
    planner.Overlays()
}

/** As far as a walk goes, for what is shown around you. */
private const val WALK_M = 2500.0
private const val AREA_M = 300_000.0

private fun dayLabel(
    date: String,
    scope: TripScope,
) = if (date == scope.now.date) "Today" else weekdayText(date)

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
            fontWeight = if (selected) FontWeight.SemiBold else null,
            color = if (selected) palette.ink else palette.muted,
        )
    }
    Box(Modifier.height(2.dp).fillMaxWidth().background(if (selected) palette.ink else palette.ground))
}

@Composable
private fun SpotRow(
    scope: TripScope,
    spot: Around,
    date: String,
    onOpen: () -> Unit,
    onPlan: () -> Unit,
) {
    val (idea, planned, done, meters) = spot
    val day = dayLabel(date, scope)
    ListRow(
        placeName(idea.name, scope.localName(idea.place, idea.city?.lang)),
        meta =
            listOfNotNull(
                meters?.let(::distanceText),
                when {
                    done != null -> "done ${weekdayText(done)}"
                    planned != null -> "on ${weekdayText(planned.date)}"
                    else -> idea.priority.replaceFirstChar(Char::uppercase)
                },
                idea.hours.textAt(date, scope.now).takeIf { done == null },
            ).joinToString(" · "),
        faded = done != null,
        leading = { Symbol(categoryIcons[idea.category] ?: R.drawable.ic_attractions, tint = palette.muted) },
        trailing = {
            if (done != null) {
                Symbol(R.drawable.ic_check, label = "Done", tint = palette.past, modifier = Modifier.padding(12.dp))
            } else {
                Action(
                    day,
                    weight = Weight.TEXT,
                    icon = if (planned == null) R.drawable.ic_add else R.drawable.ic_event_repeat,
                    label = "Put ${idea.name} on $day",
                    onClick = onPlan,
                )
            }
        },
        onClick = onOpen,
    )
}

private fun Context.mayLocate() =
    listOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION)
        .any { checkSelfPermission(it) == PackageManager.PERMISSION_GRANTED }

/** Where you are, only while the screen is on and only if you allowed it. */
@SuppressLint("MissingPermission")
@Composable
private fun rememberLocation(allowed: Boolean): LatLng? {
    val context = LocalContext.current
    var location by remember { mutableStateOf<LatLng?>(null) }
    LifecycleStartEffect(allowed) {
        val manager = context.getSystemService(LocationManager::class.java)
        val listener = LocationListener { at: Location -> location = LatLng(at.latitude, at.longitude) }
        val provider = LocationManager.FUSED_PROVIDER
        if (allowed && context.mayLocate() && manager.hasProvider(provider)) {
            manager.getLastKnownLocation(provider)?.let(listener::onLocationChanged)
            val request =
                LocationRequest
                    .Builder(5_000)
                    .setQuality(LocationRequest.QUALITY_BALANCED_POWER_ACCURACY)
                    .setMinUpdateDistanceMeters(10f)
                    .build()
            manager.requestLocationUpdates(provider, request, context.mainExecutor, listener)
        }
        onStopOrDispose { manager.removeUpdates(listener) }
    }
    return location
}
