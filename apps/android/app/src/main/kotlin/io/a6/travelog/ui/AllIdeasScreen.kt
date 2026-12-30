package io.a6.travelog.ui

import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Text
import androidx.compose.material3.TextField
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.dp
import io.a6.travelog.R
import io.a6.travelog.data.FoundPlaces
import io.a6.travelog.data.IdeaSource
import io.a6.travelog.data.Paths
import io.a6.travelog.data.Plan
import io.a6.travelog.data.SharedIdea
import io.a6.travelog.data.Travelog
import io.a6.travelog.data.WriteRequest
import io.a6.travelog.data.json
import io.a6.travelog.rules.Area
import io.a6.travelog.rules.areasOf
import io.a6.travelog.rules.dayText
import io.a6.travelog.rules.distanceText
import io.a6.travelog.rules.durationText
import io.a6.travelog.rules.longDateText
import io.a6.travelog.rules.metersBetween
import io.a6.travelog.rules.on
import io.a6.travelog.rules.placeSearches
import io.a6.travelog.rules.plural
import io.a6.travelog.rules.searchIdeas
import io.a6.travelog.rules.sharedItem
import kotlinx.coroutines.launch
import kotlinx.serialization.builtins.ListSerializer

/** With this few in the list, their areas are open. */
private const val FEW = 12

/** Degrees the map may show for a search to prefer what is on it; wider it looks everywhere. */
private const val SEARCH_WIDTH = 20.0

/** Own Ideas a search shows at most, so the new places stay in reach. */
private const val FOUND_MAX = 6

private const val SAME = "same"
private const val PLACELESS = "placeless"

private val SharedIdea.localText get() = localName.takeIf { !localNameHidden && !it.isNullOrEmpty() }

/** Every Idea on this server, whichever Trip it came from, on one map: to look around, add and tidy up. */
@Composable
fun AllIdeasScreen(
    app: Travelog,
    pages: Pages,
) {
    val answer by app.answer(Paths.ALL_IDEAS, ListSerializer(SharedIdea.serializer()))
    var map by rememberSaveable { mutableStateOf(false) }

    /** Only the visited ones, or only the others. */
    var visited by rememberSaveable { mutableStateOf<Boolean?>(null) }
    var openedId by rememberSaveable { mutableStateOf<String?>(null) }
    var turned by rememberSaveable { mutableStateOf(emptyList<String>()) }
    val seen = rememberSeen()
    val all = answer.value
    Column(Modifier.fillMaxSize()) {
        TopBar(app, "All Ideas", pages::back) {
            IconAction(if (map) R.drawable.ic_list else R.drawable.ic_map, if (map) "List" else "Map") { map = !map }
            IconAction(R.drawable.ic_add, "Find or add a place") {
                val near = seen.area?.takeIf { it.width <= SEARCH_WIDTH }?.middle
                pages.open(FindSharedPage(near?.lat, near?.lng))
            }
        }
        if (all == null) {
            if (answer.pending) Loading() else Empty("The Ideas aren't on the phone", answer.problem.orEmpty())
            return@Column
        }
        if (all.isEmpty()) {
            Empty(
                "No Ideas yet",
                "Save places you might want to visit one day. Every Trip shows the ones near its Stops by itself.",
            ) {
                Action("Find or add a place", weight = Weight.PRIMARY, icon = R.drawable.ic_search) {
                    pages.open(FindSharedPage())
                }
            }
            return@Column
        }
        Row(
            Modifier
                .horizontalScroll(rememberScrollState())
                .padding(horizontal = Side)
                .padding(bottom = 8.dp)
                .selectableGroup(),
            Arrangement.spacedBy(8.dp),
        ) {
            for ((label, value) in listOf("All" to null, "Not visited" to false, "Visited" to true)) {
                Option(label, visited == value) { visited = value }
            }
        }
        Line()
        val shown = remember(all, visited) { all.filter { visited == null || (it.visited != null) == visited } }
        if (map) {
            IdeasMap(app, remember(shown) { shown.map { it.idea.marker } }, openedId, seen, "all") { openedId = it }
            return@Column
        }
        val listed = remember(shown, seen.area) { shown.on(seen.area) }
        val byId = remember(all) { all.associateBy { it.id } }
        val areas = remember(listed) { areasOf(listed.map { it.idea }, emptyList()) }
        val pairs =
            remember(listed) {
                val here = listed.associateBy { it.id }
                listed.flatMap { a -> a.maybeSame.filter { a.id < it }.mapNotNull { id -> here[id]?.let { a to it } } }
            }

        fun LazyListScope.fold(
            key: String,
            title: String,
            names: List<String>,
            byItself: Boolean = false,
            content: LazyListScope.() -> Unit,
        ) {
            if (names.isEmpty()) return
            val open = if (byItself) "!$key" !in turned else key in turned
            item("fold:$key") {
                AreaRow(title, null, names, open) {
                    turned = turned.filter { it != key && it != "!$key" } + if (open) "!$key" else key
                }
            }
            if (open) content()
        }

        fun LazyListScope.rows(ideas: List<SharedIdea>) =
            items(ideas, key = { it.id }) { idea -> SharedRow(idea) { openedId = idea.id } }

        fun ideasOf(area: Area) = area.ideas.mapNotNull { byId[it.id] }
        LazyColumn(Modifier.fillMaxSize().navigationBarsPadding()) {
            item("seen") { OnMapNote(listed.size, shown.size, seen) }
            if (shown.isEmpty()) {
                item("none") {
                    Quiet(
                        if (visited == true) {
                            "None yet: an Idea counts as visited once a Trip that had it is over."
                        } else {
                            "You have been to all of them."
                        },
                        Modifier.padding(Side),
                    )
                }
            }
            fold(SAME, "Same place?", pairs.map { (a, b) -> "${a.name} and ${b.name}" }) {
                items(pairs, key = { (a, b) -> "${a.id} ${b.id}" }) { (a, b) ->
                    Column(Modifier.padding(horizontal = Side, vertical = 12.dp)) {
                        Text("${a.name}\n${b.name}", style = Type.title, color = palette.ink)
                        SamePlace(app, a, b)
                    }
                    Line(Modifier.padding(horizontal = Side))
                }
            }
            val (alone, groups) = areas.partition { it.ideas.size == 1 }
            for (area in groups.sortedWith(compareBy({ -it.ideas.size }, { it.name }))) {
                fold(area.key, area.name, area.ideas.map { it.name }, byItself = listed.size <= FEW) {
                    rows(ideasOf(area))
                }
            }
            // One alone in its area has nothing to fold.
            if (alone.isNotEmpty()) {
                if (groups.isNotEmpty()) {
                    item("others") { Heading("Other Ideas", Modifier.padding(Side, 20.dp, Side, 4.dp)) }
                }
                rows(alone.flatMap(::ideasOf).sortedBy { it.name })
            }
            val placeless = listed.filter { it.at == null }
            fold(PLACELESS, "Without a place", placeless.map { it.name }) { rows(placeless) }
        }
    }
    all?.find { it.id == openedId }?.let { idea ->
        SharedIdeaSheet(app, pages, idea, all.filter { it.id in idea.maybeSame }, { openedId = it }) { openedId = null }
    }
}

@Composable
private fun SharedRow(
    idea: SharedIdea,
    onOpen: () -> Unit,
) = ListRow(
    placeName(idea.name, idea.localText),
    meta =
        idea.idea.visitedText
            ?: idea.trips.filter { !it.hidden }.joinToString(" · ") { it.name },
    leading = { Symbol(categoryIcons[idea.category] ?: R.drawable.ic_attractions, tint = palette.muted) },
    onClick = onOpen,
)

/** Everything about one of All Ideas: what every Trip shares, and which Trips it is on. */
@Composable
private fun SharedIdeaSheet(
    app: Travelog,
    pages: Pages,
    idea: SharedIdea,
    /** Those that may be the same place. */
    others: List<SharedIdea>,
    onOpen: (String) -> Unit,
    onClose: () -> Unit,
) {
    val context = LocalContext.current
    var deleting by rememberSaveable { mutableStateOf(false) }
    if (deleting) {
        ConfirmDelete("Delete ${idea.name}?", idea.deleteText, { deleting = false }, "Delete everywhere") {
            app.changeShared(Plan.deleteShared(idea.id), said = "${idea.name} deleted")
        }
        return
    }
    Sheet(onClose) {
        val picture =
            rememberPictureChange(
                app,
                idea.name,
                idea.picture,
                placeSearches(idea.name, idea.city?.name),
                listOf(Paths.ALL_IDEAS),
            ) { Plan.setSharedPicture(idea.id, it) }
        picture.Cover(Modifier.padding(bottom = 12.dp))
        picture.Overlays()
        Column(Modifier.padding(horizontal = Side).padding(bottom = 8.dp)) {
            Heading(idea.name)
            idea.localText?.let { Text(it, style = Type.body, color = palette.muted) }
            Quiet(
                listOfNotNull(categoryNames[idea.category], "about ${durationText(idea.durationMin)}")
                    .joinToString(" · "),
            )
            if (!idea.address.isNullOrBlank()) Quiet(idea.address)
            if (idea.at == null) Quiet("No place yet, so it isn't on the map")
            idea.visited?.let { Quiet("Visited on ${it.tripName}, ${longDateText(it.date)}") }
            if (idea.notes.isNotBlank()) Notes(idea.notes, Modifier.padding(vertical = 8.dp))
            for (link in idea.links) Notes(link)
            if (idea.placeRef?.startsWith("wikivoyage:") == true) GuideOf(app, idea.placeRef, hours = true)
        }
        for (trip in idea.trips) {
            val dates = trip.dates.map(if (trip.over) ::longDateText else ::dayText)
            ListRow(
                trip.name,
                meta = (listOfNotNull("hidden there".takeIf { trip.hidden }) + dates).joinToString(" · "),
                leading = { Symbol(R.drawable.ic_route, tint = palette.muted) },
                onClick = {
                    onClose()
                    pages.closeAll()
                    app.open(trip.tripId)
                },
            )
        }
        for (other in others) {
            Column(Modifier.padding(horizontal = Side, vertical = 12.dp)) {
                Text("Same place as ${other.name}?", style = Type.title, color = palette.ink)
                SamePlace(app, idea, other, onOpen)
            }
            Line(Modifier.padding(horizontal = Side))
        }
        ListRow("Edit", leading = { Symbol(R.drawable.ic_edit) }, onClick = {
            onClose()
            pages.open(EditSharedPage(idea.id))
        })
        if (picture.shown == null) picture.FindRow()
        if (idea.at != null || idea.placeRef != null) {
            ListRow("Open in Google Maps", leading = { Symbol(R.drawable.ic_open_in_new) }, onClick = {
                context.open(placeLink(idea.name, idea.at, idea.placeRef))
            })
        }
        ListRow("Delete everywhere", leading = { Symbol(R.drawable.ic_close) }, onClick = { deleting = true })
    }
}

private val SharedIdea.deleteText: String
    get() {
        val planned = trips.filter { it.dates.isNotEmpty() }
        val gone =
            when {
                planned.isNotEmpty() -> {
                    "It goes from every Trip, with its Visits on " +
                        planned.joinToString { "${it.name} (${plural(it.dates.size, "day")})" } + "."
                }

                trips.isNotEmpty() -> {
                    "It goes from ${trips.joinToString { it.name }} too."
                }

                else -> {
                    "No Trip has plans for it."
                }
            }
        return "$gone To only stop showing it on one Trip, hide it there."
    }

/** Asks about two Ideas that look like the same place: only you know whether they are. */
@Composable
private fun SamePlace(
    app: Travelog,
    a: SharedIdea,
    b: SharedIdea,
    /** With the id of the one that stays. */
    onMerged: (String) -> Unit = {},
) {
    var asking by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    val coroutines = rememberCoroutineScope()

    fun send(
        request: WriteRequest,
        said: String? = null,
        done: () -> Unit = {},
    ) {
        busy = true
        coroutines.launch {
            val problem = app.changeShared(request, said)
            busy = false
            asking = false
            if (problem == null) done() else app.say(problem)
        }
    }

    fun merge(
        stays: SharedIdea,
        goes: SharedIdea,
    ) = send(Plan.mergeShared(stays.id, goes.id), "${stays.name} is one Idea now") { onMerged(stays.id) }
    val from = a.at
    val to = b.at
    if (from != null && to != null) Quiet("${distanceText(metersBetween(from, to))} from each other")
    Row(Modifier.padding(top = 8.dp), Arrangement.spacedBy(8.dp)) {
        Action("Same place", enabled = !busy, label = "${a.name} and ${b.name} are the same place") { asking = true }
        Action(
            "Not the same",
            weight = Weight.TEXT,
            enabled = !busy,
            label = "${a.name} and ${b.name} are not the same place",
        ) { send(Plan.keepApart(a.id, b.id)) }
    }
    if (!asking) return
    AlertDialog(
        onDismissRequest = { if (!busy) asking = false },
        confirmButton = {
            if (a.name == b.name) {
                Action("Make them one", enabled = !busy) { merge(a, b) }
            } else {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Action("Call it ${a.name}", Modifier.fillMaxWidth(), enabled = !busy) { merge(a, b) }
                    Action("Call it ${b.name}", Modifier.fillMaxWidth(), enabled = !busy) { merge(b, a) }
                }
            }
        },
        dismissButton = { Action("Cancel", weight = Weight.TEXT, enabled = !busy) { asking = false } },
        title = { Text("Make them one Idea?") },
        text = {
            Text(
                "The Trips of both show the one Idea, with their days, notes and Documents as they are. " +
                    "This can't be undone.",
            )
        },
        containerColor = palette.ground,
    )
}

/** One field for the Ideas there are and for new places, which are saved in one tap. */
@Composable
fun FindSharedScreen(
    app: Travelog,
    pages: Pages,
    page: FindSharedPage,
) {
    val answer by app.answer(Paths.ALL_IDEAS, ListSerializer(SharedIdea.serializer()))
    val all = answer.value.orEmpty()
    var text by rememberSaveable { mutableStateOf("") }
    // What was tapped may be sent again after a lost answer: with the same id there is still one Idea.
    var ids by rememberSaveable { mutableStateOf("{}") }

    fun idOf(source: IdeaSource): String {
        val known = json.decodeFromString<Map<String, String>>(ids)
        val key = json.encodeToString(source)
        return known[key] ?: newKey().also { ids = json.encodeToString(known + (key to it)) }
    }
    val session = rememberSaveable { newKey() }
    var adding by remember { mutableStateOf<IdeaSource?>(null) }
    var problem by remember { mutableStateOf<String?>(null) }
    var openedId by rememberSaveable { mutableStateOf<String?>(null) }
    val typed = text.trim()
    val link = sharedItem(null, typed)?.url
    val search by app.search(
        typed.takeIf { it.length >= 2 && link == null },
        FoundPlaces.serializer(),
    ) { Plan.places(it, session, page) }
    val coroutines = rememberCoroutineScope()

    fun add(source: IdeaSource) {
        if (adding != null) return
        adding = source
        pages.busy = true
        coroutines.launch {
            try {
                problem = app.addShared(idOf(source), source, session)
                if (problem == null) pages.close()
            } finally {
                adding = null
                pages.busy = false
            }
        }
    }

    @Composable
    fun NewRow(
        source: IdeaSource,
        icon: Int,
        name: String,
        meta: String,
    ) = ListRow(
        name,
        meta = if (adding == source) "Saving…" else meta,
        leading = { Symbol(icon, tint = palette.muted) },
        trailing = {
            Action(
                "Add",
                weight = Weight.TEXT,
                icon = R.drawable.ic_add,
                enabled = adding == null,
                label = "Add $name to All Ideas",
            ) { add(source) }
        },
        onClick = { add(source) },
    )
    val focus = remember { FocusRequester() }
    LaunchedEffect(Unit) { if (text.isEmpty()) focus.requestFocus() }
    Column(Modifier.fillMaxSize()) {
        TopBar(app, "Add to All Ideas", pages::back)
        TextField(
            text,
            { text = it },
            Modifier.fillMaxWidth().padding(horizontal = Side, vertical = 8.dp).focusRequester(focus),
            label = { Text("Find or add a place") },
            placeholder = { Text("A name, or a Google Maps link") },
            leadingIcon = { Symbol(R.drawable.ic_search, tint = palette.muted) },
            singleLine = true,
            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
        )
        problem?.let { Column(Modifier.padding(horizontal = Side, vertical = 8.dp)) { Problem(it) } }
        val own =
            if (typed.isEmpty() || link != null) {
                emptyList()
            } else {
                searchIdeas(all.map { it.idea }, typed).take(FOUND_MAX).mapNotNull { found ->
                    all.find { it.id == found.id }
                }
            }
        val known = remember(all) { all.mapNotNullTo(mutableSetOf()) { it.placeRef } }
        val found =
            search.value
                ?.suggestions
                .orEmpty()
                .filter { it.ref !in known }
        LazyColumn(Modifier.fillMaxSize().navigationBarsPadding()) {
            if (own.isNotEmpty()) {
                item("own") { Heading("Your Ideas", Modifier.padding(Side, 16.dp, Side, 4.dp)) }
                items(own, key = { it.id }) { idea -> SharedRow(idea) { if (adding == null) openedId = idea.id } }
            }
            if (typed.isEmpty()) {
                item("hint") { Quiet("Your own Ideas come first, then new places.", Modifier.padding(Side)) }
            } else {
                item("new") { Heading("New", Modifier.padding(Side, 16.dp, Side, 4.dp)) }
                if (link != null) {
                    item("link") {
                        NewRow(IdeaSource(url = link), R.drawable.ic_open_in_new, "The place from this link", link)
                    }
                } else {
                    items(found, key = { "place:${it.ref}" }) { place ->
                        val from = if (place.ref.startsWith("osm:")) "OpenStreetMap" else "Google"
                        NewRow(
                            IdeaSource(ref = place.ref),
                            R.drawable.ic_attractions,
                            place.mainText,
                            listOfNotNull(place.secondaryText, from).joinToString(" · "),
                        )
                    }
                    item("name") {
                        NewRow(
                            IdeaSource(name = typed),
                            R.drawable.ic_lightbulb,
                            "“$typed”",
                            "An Idea without a place",
                        )
                    }
                    item("note") {
                        val note =
                            when {
                                typed.length < 2 -> null
                                search.pending -> "Searching places…"
                                search.problem != null -> search.problem
                                found.isEmpty() -> "No new places found."
                                else -> null
                            }
                        if (note != null) Quiet(note, Modifier.padding(Side))
                    }
                }
            }
        }
    }
    all.find { it.id == openedId }?.let { idea ->
        SharedIdeaSheet(app, pages, idea, all.filter { it.id in idea.maybeSame }, { openedId = it }) { openedId = null }
    }
}
