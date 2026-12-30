package io.a6.travelog.ui

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Text
import androidx.compose.material3.TextField
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.State
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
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
import io.a6.travelog.data.Idea
import io.a6.travelog.data.IdeaFields
import io.a6.travelog.data.IdeaSource
import io.a6.travelog.data.KeptWith
import io.a6.travelog.data.Loaded
import io.a6.travelog.data.Paths
import io.a6.travelog.data.Plan
import io.a6.travelog.data.SharedIdea
import io.a6.travelog.data.Travelog
import io.a6.travelog.data.json
import io.a6.travelog.rules.dayText
import io.a6.travelog.rules.destinationOf
import io.a6.travelog.rules.distanceText
import io.a6.travelog.rules.isInCity
import io.a6.travelog.rules.longDateText
import io.a6.travelog.rules.metersBetween
import io.a6.travelog.rules.searchIdeas
import io.a6.travelog.rules.sharedItem
import io.a6.travelog.rules.stopsOn
import io.a6.travelog.rules.weekdayText
import io.a6.travelog.rules.with
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.serialization.DeserializationStrategy
import kotlinx.serialization.builtins.ListSerializer

/** Own Ideas shown at most, so the new places stay in reach. */
private const val OWN_MAX = 6

/** One field for your own Ideas and for new places. Each goes on the day in one tap, or opens first. */
@Composable
fun SearchScreen(
    scope: TripScope,
    page: Page.Search,
) {
    val app = scope.app
    val trip = scope.trip
    val stop = trip.stops.find { it.id == page.stopId } ?: page.date?.let { trip.stopsOn(it).lastOrNull() }
    val destination = trip.destinationOf(stop)
    // Without Stops nothing is near one: then all there are.
    val path = if (trip.stops.isEmpty()) Paths.everywhere(scope.tripId) else Paths.ideas(scope.tripId)
    val answer by app.answer(path, ListSerializer(Idea.serializer()), List<Idea>::with)
    val ideas = answer.value.orEmpty()
    // The day a choice of days starts around.
    val around =
        page.date
            ?: scope.now.date.takeIf { stop != null && it in stop.arriveDate..stop.departDate }
            ?: stop?.arriveDate
            ?: scope.now.date
    val planner = rememberIdeaPlanner(scope, around)
    val coroutines = rememberCoroutineScope()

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
    ) { Plan.places(it, session, destination) }

    fun plan(idea: Idea) {
        if (page.date == null) {
            planner.choose(idea)
        } else {
            planner.plan(idea, page.date, after = page.after)
            scope.pages.close()
        }
    }

    fun add(source: IdeaSource) {
        if (adding != null) return
        adding = source
        scope.pages.busy = true
        problem = null
        val id = idOf(source)
        val keptWith = KeptWith(destination?.id).takeIf { source.name != null }
        coroutines.launch {
            try {
                val request = Plan.createIdea(scope.tripId, id, source, session, IdeaFields(keptWith = keptWith))
                val made = app.keepIdea(scope.tripId, id, request, IdeaFields())
                problem = made.problem
                if (made.problem == null) made.idea?.let(::plan) ?: app.say("It is an Idea now, without a day")
            } finally {
                adding = null
                scope.pages.busy = false
            }
        }
    }

    val dayLabel = page.date?.let { if (it == scope.now.date) "Today" else weekdayText(it) } ?: "Day"

    @Composable
    fun DayButton(
        name: String,
        busy: Boolean,
        onClick: () -> Unit,
    ) = Action(
        dayLabel,
        weight = Weight.TEXT,
        icon = R.drawable.ic_add,
        enabled = !busy,
        label = "Put $name on ${page.date?.let(::dayText) ?: "a day"}",
        onClick = onClick,
    )

    @Composable
    fun NewRow(
        source: IdeaSource,
        icon: Int,
        name: String,
        meta: String,
        start: String = name,
    ) = ListRow(
        name,
        meta = if (adding == source) "Saving…" else meta,
        leading = { Symbol(icon, tint = palette.muted) },
        trailing = { DayButton(name, adding != null) { add(source) } },
        onClick = {
            // What is being saved goes on a day afterwards: nothing may leave the page before.
            if (adding == null) {
                scope.pages
                    .open(Page.NewIdea(source, idOf(source), start, session, destination?.id, page.date, page.after))
            }
        },
    )

    val focus = remember { FocusRequester() }
    LaunchedEffect(Unit) { if (text.isEmpty()) focus.requestFocus() }
    Column(Modifier.fillMaxSize()) {
        TopBar(app, "Add to ${page.date?.let(::dayText) ?: destination?.name ?: "the Trip"}", scope.pages::back)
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
            when {
                link != null -> emptyList()
                typed.isNotEmpty() -> searchIdeas(ideas, typed).take(OWN_MAX)
                destination == null -> emptyList()
                else -> ideas.filter { it.visits.isEmpty() && isInCity(it.at, it.destinationId, destination) }
            }
        val known = remember(ideas) { ideas.mapNotNullTo(mutableSetOf()) { it.placeRef } }
        val found =
            search.value
                ?.suggestions
                .orEmpty()
                .filter { it.ref !in known }
        LazyColumn(Modifier.fillMaxSize().navigationBarsPadding()) {
            if (own.isNotEmpty()) {
                item("own") { Heading("Your Ideas", Modifier.padding(Side, 16.dp, Side, 4.dp)) }
                items(own, key = { it.id }) { idea ->
                    val planned = idea.visits.firstOrNull()
                    val at = idea.at
                    val away = destination?.at?.takeIf { at != null }?.let { metersBetween(it, at!!) }
                    ListRow(
                        placeName(idea.name, scope.localName(idea.place, idea.city?.lang)),
                        meta =
                            listOfNotNull(
                                categoryNames[idea.category],
                                away
                                    ?.takeIf { !isInCity(at, idea.destinationId, destination) }
                                    ?.let {
                                        "${distanceText(it)} from ${destination.name}"
                                    },
                                planned?.let { "on ${dayText(it.date)}" },
                            ).joinToString(" · "),
                        leading = {
                            Symbol(categoryIcons[idea.category] ?: R.drawable.ic_attractions, tint = palette.muted)
                        },
                        trailing =
                            if (planned ==
                                null
                            ) {
                                ({ DayButton(idea.name, adding != null) { plan(idea) } })
                            } else {
                                null
                            },
                        onClick = { if (adding == null) openedId = idea.id },
                    )
                }
            }
            if (typed.isNotEmpty()) {
                item("new") { Heading("New", Modifier.padding(Side, 16.dp, Side, 4.dp)) }
            }
            if (link != null) {
                item("link") {
                    NewRow(IdeaSource(url = link), R.drawable.ic_open_in_new, "The place from this link", link, "")
                }
            } else if (typed.isNotEmpty()) {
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
                        typed,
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
            } else if (own.isEmpty()) {
                item("hint") { Quiet("Your own Ideas come first, then new places.", Modifier.padding(Side)) }
            }
        }
    }
    ideas.find { it.id == openedId }?.let { idea ->
        IdeaSheet(scope, idea, { planner.choose(idea) }) { openedId = null }
    }
    planner.Overlays()
}

/** Asks as you type, a moment after the last key. Null asks nothing. */
@Composable
fun <T> Travelog.search(
    typed: String?,
    of: DeserializationStrategy<T>,
    path: (String) -> String,
): State<Loaded<T>> =
    // Starts over with each key: what was found stays until there is something newer.
    produceState(Loaded(pending = false), typed) {
        if (typed == null) {
            value = Loaded(pending = false)
            return@produceState
        }
        value = value.copy(problem = null, pending = true)
        delay(250)
        value = ask(path(typed), of)
    }

/** An Idea with what can be done with it. */
@Composable
fun IdeaSheet(
    scope: TripScope,
    idea: Idea,
    onDay: () -> Unit,
    onClose: () -> Unit,
) = Sheet(onClose) {
    val context = LocalContext.current

    @Composable
    fun Do(
        icon: Int,
        text: String,
        action: () -> Unit,
    ) = ListRow(text, leading = { Symbol(icon) }, onClick = {
        onClose()
        action()
    })
    val planned = idea.visits.filter { it.status == "planned" }.minByOrNull { it.date }
    val all by scope.app.answer(Paths.ALL_IDEAS, ListSerializer(SharedIdea.serializer()))
    val others =
        all.value?.find { it.id == idea.spotId }?.trips.orEmpty().filter {
            it.tripId != scope.tripId && it.tripId != idea.visited?.tripId && !it.hidden
        }
    val picture = rememberIdeaPicture(scope, idea)
    picture.Cover(Modifier.padding(bottom = 12.dp))
    Column(Modifier.padding(horizontal = Side).padding(bottom = 8.dp)) {
        IdeaText(scope, idea.place, idea.city?.lang)
        Quiet(
            listOfNotNull(
                categoryNames[idea.category],
                priorityNames[idea.priority],
                planned?.let { "on ${dayText(it.date)}" },
            ).joinToString(" · "),
        )
        idea.visited?.let { Quiet("Visited on ${it.tripName}, ${longDateText(it.date)}") }
        for (other in others) {
            Quiet((listOf("Also on ${other.name}") + other.dates.map(::dayText)).joinToString(" · "))
        }
        if (idea.hasOwn) Quiet("Notes and duration only for this Trip")
    }
    DocumentRows(scope, "idea", idea.id)
    Do(
        if (planned == null) R.drawable.ic_add else R.drawable.ic_event_repeat,
        if (planned == null) "Put on a day" else "Move to another day",
        onDay,
    )
    Do(R.drawable.ic_edit, "Edit") { scope.pages.open(Page.EditIdea(idea.id)) }
    if (picture.shown == null) picture.FindRow()
    Do(R.drawable.ic_navigation, "Navigate") {
        context.open(directionsLink(idea.name, idea.at, idea.placeRef))
    }
    Do(R.drawable.ic_visibility_off, "Hide on this Trip") { scope.app.hideIdea(scope.tripId, idea) }
    picture.Overlays()
}
