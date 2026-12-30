package io.a6.travelog.ui

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.SnackbarDuration
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.SnackbarResult
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.State
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.net.toUri
import androidx.lifecycle.compose.LifecycleStartEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import io.a6.travelog.R
import io.a6.travelog.data.Fit
import io.a6.travelog.data.Loaded
import io.a6.travelog.data.Overview
import io.a6.travelog.data.Paths
import io.a6.travelog.data.Travelog
import io.a6.travelog.data.TripSummary
import io.a6.travelog.data.Write
import io.a6.travelog.data.with
import io.a6.travelog.rules.Clock
import io.a6.travelog.rules.rangeText
import io.a6.travelog.rules.with
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.collectLatest
import kotlinx.serialization.DeserializationStrategy
import kotlinx.serialization.builtins.ListSerializer
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter

/** An answer of the server on a screen: its copy at once, then the newest, with what is waiting on top. */
@Composable
fun <T> Travelog.answer(
    path: String,
    of: DeserializationStrategy<T>,
    change: ((T, Write) -> T)? = null,
): State<Loaded<T>> {
    LifecycleStartEffect(path) {
        fetch(path)
        onStopOrDispose {}
    }
    val flow: Flow<Loaded<T>> =
        remember(path) { observe(path, of).let { if (change == null) it else it.with(writes, change) } }
    // What is in memory is there from the start, so a list that comes back keeps its place.
    val start =
        remember(path) {
            val last = last(path, of)?.let { if (change == null) it else writes.value.fold(it, change) }
            Loaded(last, pending = last == null)
        }
    return key(path) { flow.collectAsStateWithLifecycle(start) }
}

@Composable
private fun <T> key(
    path: String,
    content: @Composable () -> T,
): T = androidx.compose.runtime.key(path) { content() }

@Composable
fun AppScreen(app: Travelog) {
    val session by app.session.collectAsStateWithLifecycle()
    val fit by app.fit.collectAsStateWithLifecycle()
    val update by app.update.collectAsStateWithLifecycle()
    val signedOut by app.signedOut.collectAsStateWithLifecycle()
    val tripId by app.tripId.collectAsStateWithLifecycle()
    val snackbar = remember { SnackbarHostState() }
    val context = LocalContext.current
    LaunchedEffect(Unit) {
        // The newest replaces the one before it, and its Undo: what came after may no longer fit that.
        app.messages.collectLatest { message ->
            val result =
                snackbar.showSnackbar(
                    message.text,
                    if (message.undo == null) null else "Undo",
                    duration = if (message.undo == null) SnackbarDuration.Short else SnackbarDuration.Long,
                )
            if (result == SnackbarResult.ActionPerformed) message.undo?.invoke()
        }
    }
    Box(Modifier.fillMaxSize().background(palette.ground)) {
        Column(Modifier.statusBarsPadding().imePadding()) {
            val server = session?.server
            if (server == null) {
                SignInScreen(app)
                return@Column
            }
            when (fit) {
                Fit.OK, null -> {}

                Fit.UPDATE_APP -> {
                    val words = update?.run { problem ?: words.takeIf { progress != null } }
                    Banner(
                        "This app is too old for the server. ${words ?: "Install the newest one."}",
                        update?.takeIf { it.progress == null }?.step,
                        problem = true,
                        onAction = app::installUpdate,
                    )
                }

                Fit.UPDATE_SERVER -> {
                    Banner("The server is too old for this app. Update it.", problem = true)
                }
            }
            if (signedOut) {
                Banner("You were signed out. What you change waits until you are back in.", "Sign in") {
                    app.startSignIn(server)?.let { context.open(it.toUri()) }
                }
            }
            when (val id = tripId) {
                null -> TripsScreen(app)
                else -> androidx.compose.runtime.key(id) { TripScreen(app, id) }
            }
        }
        // Above the tabs, and above the keyboard: its Undo has to be in reach while a search goes on.
        SnackbarHost(
            snackbar,
            Modifier
                .align(Alignment.BottomCenter)
                .navigationBarsPadding()
                .imePadding()
                .padding(bottom = 64.dp),
        )
    }
}

/** What every screen of a Trip needs. */
class TripScope(
    val app: Travelog,
    val tripId: String,
    val trip: Overview,
    val now: Clock,
    val pages: Pages,
    /** Leaves the pages for a day under Days, or for a Stop under Route. */
    val showDay: (String) -> Unit,
    val showStop: (String) -> Unit,
)

enum class Tab(
    val label: String,
    val icon: Int,
    val selectedIcon: Int,
) {
    DAYS("Days", R.drawable.ic_calendar_view_day, R.drawable.ic_calendar_view_day_filled),
    ROUTE("Route", R.drawable.ic_route, R.drawable.ic_route_filled),
    IDEAS("Ideas", R.drawable.ic_lightbulb, R.drawable.ic_lightbulb_filled),
    INBOX("Inbox", R.drawable.ic_inbox, R.drawable.ic_inbox_filled),
    MORE("More", R.drawable.ic_more_horiz, R.drawable.ic_more_horiz),
}

@Composable
private fun TripScreen(
    app: Travelog,
    tripId: String,
) {
    val overview by app.answer(Paths.trip(tripId), Overview.serializer(), Overview::with)
    LaunchedEffect(tripId) { app.keep(tripId) }
    val trip = overview.value
    if (trip == null) {
        TopBar(app, "Trip", back = { app.open(null) })
        when {
            overview.pending -> Loading()
            else -> Empty("This Trip isn't here", overview.problem ?: "It may have been deleted, or it isn't yours.")
        }
        return
    }
    val now by rememberClock(trip)
    val update by app.update.collectAsStateWithLifecycle()
    val pages = rememberPages()
    // Keeps where the lists were while a page is in front of them.
    val behind = rememberSaveableStateHolder()
    var tab by rememberSaveable { mutableStateOf(if (trip.stops.isEmpty()) Tab.ROUTE else Tab.DAYS) }
    var stopId by rememberSaveable { mutableStateOf<String?>(null) }
    // Null is today, also after midnight.
    var picked by rememberSaveable { mutableStateOf<String?>(null) }
    val date = picked?.takeIf { it in trip.trip.startDate..trip.trip.endDate } ?: trip.dayOf(now)

    fun show(day: String) {
        picked = day.takeIf { it != trip.dayOf(now) }
        stopId = null
        tab = Tab.DAYS
        pages.closeAll()
    }

    fun showStop(id: String) {
        stopId = id
        tab = Tab.ROUTE
        pages.closeAll()
    }
    val scope = remember(app, trip, now) { TripScope(app, tripId, trip, now, pages, ::show, ::showStop) }
    // Of a Stop that was deleted, here or elsewhere.
    LaunchedEffect(trip.stops) { if (trip.stops.none { it.id == stopId }) stopId = null }
    if (pages.top != null) {
        PageInFront(pages, behind) { PageScreen(scope, it) }
        return
    }
    BackHandler(tab != Tab.DAYS || stopId != null || picked != null) {
        when {
            stopId != null -> stopId = null
            tab != Tab.DAYS -> tab = Tab.DAYS
            else -> picked = null
        }
    }
    Column(Modifier.fillMaxSize()) {
        Box(Modifier.weight(1f).consumeWindowInsets(WindowInsets.navigationBars)) {
            behind.SaveableStateProvider("$tab $stopId") {
                when (tab) {
                    Tab.DAYS -> {
                        DaysScreen(scope, date, onDate = { picked = it.takeIf { day -> day != trip.dayOf(now) } })
                    }

                    Tab.ROUTE -> {
                        val stop = trip.stops.find { it.id == stopId }
                        if (stop == null) {
                            RouteScreen(scope, onStop = { stopId = it }, onDay = ::show)
                        } else {
                            StopScreen(scope, stop, onBack = { stopId = null }, onDay = ::show)
                        }
                    }

                    Tab.IDEAS -> {
                        IdeasScreen(scope)
                    }

                    Tab.INBOX -> {
                        InboxScreen(scope)
                    }

                    Tab.MORE -> {
                        MoreScreen(scope)
                    }
                }
            }
        }
        Line()
        Row(Modifier.fillMaxWidth().navigationBarsPadding()) {
            for (entry in Tab.entries) {
                val selected = entry == tab
                Column(
                    Modifier
                        .weight(1f)
                        .selectable(selected, role = Role.Tab) {
                            // The tab you are on leads back to where it starts.
                            if (selected || entry == Tab.ROUTE) stopId = null
                            if (selected && entry == Tab.DAYS) picked = null
                            tab = entry
                        },
                    horizontalAlignment = Alignment.CenterHorizontally,
                ) {
                    Box(Modifier.fillMaxWidth().height(2.dp).background(if (selected) palette.ink else palette.ground))
                    Box(Modifier.padding(top = 6.dp)) {
                        Symbol(
                            if (selected) entry.selectedIcon else entry.icon,
                            tint = if (selected) palette.ink else palette.muted,
                        )
                        if (entry == Tab.MORE && update != null) {
                            Box(
                                Modifier
                                    .align(Alignment.TopEnd)
                                    .size(6.dp)
                                    .background(palette.ink, CircleShape)
                                    .semantics { contentDescription = "Update available" },
                            )
                        }
                    }
                    Text(
                        entry.label,
                        Modifier.padding(bottom = 8.dp),
                        fontSize = 12.sp,
                        lineHeight = 16.sp,
                        maxLines = 1,
                        fontWeight = if (selected) FontWeight.SemiBold else null,
                        color = if (selected) palette.ink else palette.muted,
                    )
                }
            }
        }
    }
}

private fun Overview.dayOf(now: Clock) = now.date.coerceIn(trip.startDate, trip.endDate)

/** Where the traveller is, to the minute while the screen is on. */
@Composable
private fun rememberClock(trip: Overview): State<Clock> {
    val clock = remember(trip) { mutableStateOf(Clock.now(trip)) }
    var visible by remember { mutableStateOf(true) }
    LifecycleStartEffect(Unit) {
        visible = true
        onStopOrDispose { visible = false }
    }
    LaunchedEffect(trip, visible) {
        while (visible) {
            clock.value = Clock.now(trip)
            delay(60_000 - System.currentTimeMillis() % 60_000)
        }
    }
    return clock
}

@Composable
fun TopBar(
    app: Travelog,
    title: String,
    back: (() -> Unit)? = null,
    actions: @Composable RowScope.() -> Unit = {},
) {
    Row(
        Modifier.fillMaxWidth().heightIn(min = 56.dp).padding(start = if (back == null) Side else 4.dp, end = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (back != null) IconAction(R.drawable.ic_arrow_back, "Back", onClick = back)
        Text(
            title,
            Modifier.weight(1f),
            style = Type.title,
            color = palette.ink,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
        actions()
        SyncMark(app)
    }
}

/** Always there, in the same place. A tap tries again. */
@Composable
private fun SyncMark(app: Travelog) {
    val online by app.online.collectAsStateWithLifecycle()
    val writes by app.writes.collectAsStateWithLifecycle()
    val refused by app.refused.collectAsStateWithLifecycle()
    val tripId by app.tripId.collectAsStateWithLifecycle()
    // Read again whenever the connection changes: then it was synced until just now.
    val synced by produceState<String?>(null, online, tripId) {
        value = app.syncedAt(tripId?.let(Paths::trip) ?: Paths.TRIPS)?.let(::momentText)
    }
    Row(
        Modifier.heightIn(min = 48.dp).clickable(onClickLabel = "Sync now", onClick = app::retry).padding(8.dp),
        Arrangement.spacedBy(6.dp),
        Alignment.CenterVertically,
    ) {
        val waiting = writes.size
        when {
            !online -> {
                Symbol(R.drawable.ic_cloud_off, size = 20.dp, tint = palette.muted)
                Quiet(
                    if (waiting >
                        0
                    ) {
                        "Offline · $waiting waiting"
                    } else {
                        "Offline" + synced?.let { " · synced $it" }.orEmpty()
                    },
                )
            }

            waiting > 0 -> {
                Symbol(R.drawable.ic_cloud_upload, size = 20.dp, tint = palette.muted)
                Quiet("$waiting waiting")
            }

            refused.size + app.unreadable > 0 -> {
                Problem("${refused.size + app.unreadable} not saved")
            }

            else -> {
                Symbol(R.drawable.ic_cloud_done, label = "Synced", size = 20.dp, tint = palette.muted)
            }
        }
    }
}

private fun momentText(at: Long): String {
    val time = Instant.ofEpochMilli(at).atZone(ZoneId.systemDefault())
    val pattern = if (time.toLocalDate() == LocalDate.now()) "HH:mm" else "d MMM HH:mm"
    return time.format(DateTimeFormatter.ofPattern(pattern, java.util.Locale.ENGLISH))
}

@Composable
private fun TripsScreen(app: Travelog) {
    val trips by app.answer(Paths.TRIPS, ListSerializer(TripSummary.serializer()))
    var creating by rememberSaveable { mutableStateOf(false) }
    if (creating) {
        NewTripScreen(app) { creating = false }
        return
    }
    val pages = rememberPages()
    val behind = rememberSaveableStateHolder()
    if (pages.top != null) {
        Column(Modifier.fillMaxSize()) {
            PageInFront(pages, behind) { if (it is SharedPage) SharedPageScreen(app, pages, it) }
        }
        return
    }
    val list = trips.value
    TopBar(app, "Travelog") {
        Action("All Ideas", weight = Weight.TEXT, icon = R.drawable.ic_lightbulb) { pages.open(AllIdeasPage) }
    }
    Row(Modifier.fillMaxWidth().padding(start = Side, end = 8.dp), verticalAlignment = Alignment.CenterVertically) {
        Heading("Trips", Modifier.weight(1f).padding(vertical = 8.dp), Type.h1)
        // Without Trips the button below says it in words.
        if (!list.isNullOrEmpty()) IconAction(R.drawable.ic_add, "New Trip") { creating = true }
    }
    when {
        list == null && trips.pending -> {
            Loading()
        }

        list == null -> {
            Empty("Can't load the Trips", trips.problem.orEmpty()) { Action("Try again", onClick = app::retry) }
        }

        list.isEmpty() -> {
            Empty("Plan your first Trip", "Start with its name and dates.") {
                Action("New Trip", weight = Weight.PRIMARY) { creating = true }
            }
        }

        else -> {
            val today = LocalDate.now().toString()
            val sorted = list.sortedWith(compareBy({ it.endDate < today }, { it.startDate }))
            LazyColumn(Modifier.fillMaxSize().navigationBarsPadding()) {
                items(sorted, key = { it.id }) { trip ->
                    ListRow(
                        trip.name,
                        meta = "${rangeText(trip.startDate, trip.endDate)} ${trip.endDate.take(4)}",
                        faded = trip.endDate < today,
                        leading = trip.picture?.let { { Thumb(app, it.picture) } },
                        onClick = { app.open(trip.id) },
                    )
                }
            }
        }
    }
}
