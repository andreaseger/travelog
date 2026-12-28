package io.a6.travelog.ui

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.unit.dp
import io.a6.travelog.R
import io.a6.travelog.data.HiddenIdea
import io.a6.travelog.data.Idea
import io.a6.travelog.data.Paths
import io.a6.travelog.rules.AreaPlace
import io.a6.travelog.rules.PlacedArea
import io.a6.travelog.rules.byPriority
import io.a6.travelog.rules.on
import io.a6.travelog.rules.positionAt
import io.a6.travelog.rules.sectionsOf
import io.a6.travelog.rules.textOf
import io.a6.travelog.rules.weekdayText
import io.a6.travelog.rules.with
import kotlinx.serialization.builtins.ListSerializer

/** Areas with up to this many Ideas that no Stop reaches are open from the start: they need a decision. */
private const val OPEN_IDEAS = 4

/**
 * The Ideas near the Trip's Stops, or all there are, by area: first the areas no Stop reaches, then what is near a
 * Stop, then the Stops' own. Or on a map, which the list follows. The same as the Ideas tab of the web's phone.
 */
@Composable
fun IdeasScreen(scope: TripScope) {
    val app = scope.app
    val trip = scope.trip
    val hasStops = trip.stops.isNotEmpty()
    var wide by rememberSaveable { mutableStateOf(false) }
    // Without Stops nothing is near one.
    val everywhere = wide || !hasStops
    val path = if (everywhere) Paths.everywhere(scope.tripId) else Paths.ideas(scope.tripId)
    val answer by app.answer(path, ListSerializer(Idea.serializer()), List<Idea>::with)
    val hidden by app.answer(Paths.hiddenIdeas(scope.tripId), ListSerializer(HiddenIdea.serializer()))
    val planner = rememberIdeaPlanner(scope, scope.now.date)
    var category by rememberSaveable { mutableStateOf<String?>(null) }
    var openedId by rememberSaveable { mutableStateOf<String?>(null) }
    var map by rememberSaveable { mutableStateOf(false) }
    val seen = rememberSeen()

    /** What was opened (true) or closed (false) by hand, as `key` or `!key`. */
    var turned by rememberSaveable { mutableStateOf(emptyList<String>()) }
    val all = answer.value
    Column(Modifier.fillMaxSize()) {
        TopBar(app, "Ideas") {
            IconAction(if (map) R.drawable.ic_list else R.drawable.ic_map, if (map) "List" else "Map") { map = !map }
            IconAction(R.drawable.ic_add, "Find or add a place") { scope.pages.open(Page.Search()) }
        }
        if (hasStops) {
            Row(
                Modifier.padding(horizontal = Side).padding(bottom = 8.dp).selectableGroup(),
                Arrangement.spacedBy(8.dp),
            ) {
                for ((label, value) in listOf("Near your Stops" to false, "Everywhere" to true)) {
                    Option(label, value == wide) {
                        wide = value
                        seen.showAll()
                    }
                }
            }
        }
        Line()
        if (all == null) {
            if (answer.pending) Loading() else Empty("The Ideas aren't on the phone", answer.problem.orEmpty())
            return@Column
        }
        if (map) {
            IdeasMap(app, all.map { it.marker }, openedId, seen, "$everywhere") { openedId = it }
            return@Column
        }
        val listed = remember(all, seen.area) { all.on(seen.area) }
        val only = category.takeIf { listed.any { it.category == category } }
        val sections = remember(trip, listed) { trip.sectionsOf(listed) }

        fun shown(ideas: List<Idea>) = ideas.filter { only == null || it.category == only }.byPriority()

        fun isOpen(
            key: String,
            byItself: Boolean,
        ) = when {
            key in turned -> true
            "!$key" in turned -> false
            else -> byItself
        }

        fun turn(
            key: String,
            open: Boolean,
        ) {
            turned = turned.filter { it != key && it != "!$key" } + if (open) "!$key" else key
        }

        fun LazyListScope.rows(ideas: List<Idea>) =
            items(ideas, key = { it.id }) { idea ->
                IdeaRow(scope, idea, { planner.choose(idea) }) { openedId = idea.id }
            }

        fun LazyListScope.areas(
            title: String,
            areas: List<PlacedArea>,
            opens: (PlacedArea) -> Boolean = { false },
        ) {
            val some = areas.map { it to shown(it.area.ideas) }.filter { it.second.isNotEmpty() }
            if (some.isEmpty()) return
            item(title) { Heading(title, Modifier.padding(Side, 20.dp, Side, 4.dp)) }
            for ((area, ideas) in some) {
                val key = area.area.key
                val open = isOpen(key, opens(area))
                item("area:$key") {
                    AreaRow(area.area.name, trip.textOf(area.place), ideas.map { it.name }, open) { turn(key, open) }
                }
                if (open) rows(ideas)
                // The next step while there is no route.
                if (area.place !is AreaPlace.In && (open || !hasStops)) {
                    item("stop:$key") {
                        Action(
                            "Make it a Stop",
                            Modifier.padding(horizontal = 12.dp),
                            Weight.TEXT,
                            R.drawable.ic_add,
                            label = "Make ${area.area.name} a Stop",
                        ) { scope.pages.open(Page.NewStop(trip.positionAt(area.place), area.area.name)) }
                    }
                }
            }
        }
        LazyColumn(Modifier.fillMaxSize()) {
            if (all.isEmpty()) {
                item("empty") {
                    Empty(
                        if (everywhere) "No Ideas yet" else "No Ideas near your Stops yet",
                        "Collect places anywhere on your way. Each Stop shows the ones around it.",
                    ) {
                        Action("Find or add a place", weight = Weight.PRIMARY, icon = R.drawable.ic_search) {
                            scope.pages.open(Page.Search())
                        }
                    }
                }
            }
            item("filters") { Categories(listed, only, { category = it }) }
            item("seen") { OnMapNote(listed.size, all.size, seen) }
            areas(if (hasStops) "Not near a Stop" else "By area", sections.open) {
                // One named after its only Idea says it all closed.
                it.area.ideas.size <= OPEN_IDEAS && it.area.ideas[0].name != it.area.name
            }
            areas("Near a Stop", sections.near)
            areas("In your Stops", sections.inStops)
            val placeless = shown(sections.placeless)
            if (placeless.isNotEmpty()) {
                item("placeless") { Heading("Without a place", Modifier.padding(Side, 20.dp, Side, 4.dp)) }
                rows(placeless)
            }
            val away = hidden.value.orEmpty()
            if (away.isNotEmpty()) {
                val open = isOpen(HIDDEN, false)
                item(HIDDEN) {
                    AreaRow("Hidden on this Trip", null, away.map { it.name }, open) { turn(HIDDEN, open) }
                }
                if (open) {
                    items(away, key = { "hidden:${it.id}" }) { idea ->
                        ListRow(
                            idea.name,
                            leading = {
                                Symbol(categoryIcons[idea.category] ?: R.drawable.ic_attractions, tint = palette.muted)
                            },
                            trailing = {
                                Action("Show", weight = Weight.TEXT, label = "Show ${idea.name} again") {
                                    app.showIdea(scope.tripId, idea)
                                }
                            },
                        )
                    }
                }
            }
        }
    }
    planner.Overlays()
    all?.find { it.id == openedId }?.let { idea ->
        IdeaSheet(scope, idea, { planner.choose(idea) }) { openedId = null }
    }
}

private const val HIDDEN = "hidden"

/** The head of a fold: its name, how many there are, and closed also which. */
@Composable
fun AreaRow(
    name: String,
    place: String?,
    ideas: List<String>,
    open: Boolean,
    onTurn: () -> Unit,
) = Column {
    val turn by animateFloatAsState(if (open) 90f else 0f)
    Row(
        Modifier
            .fillMaxWidth()
            .clickable(role = Role.Button, onClick = onTurn)
            .semantics { stateDescription = if (open) "Open" else "Closed" }
            .heightIn(min = 56.dp)
            .padding(horizontal = Side, vertical = 8.dp),
        Arrangement.spacedBy(12.dp),
        Alignment.CenterVertically,
    ) {
        Symbol(R.drawable.ic_chevron_right, Modifier.rotate(turn), tint = palette.muted)
        Column(Modifier.weight(1f)) {
            Text(placeName(name, "${ideas.size}"), style = Type.title, color = palette.ink)
            if (place != null) Quiet(place)
            if (!open && ideas.singleOrNull() != name) {
                Quiet(ideas.joinToString(), maxLines = 1)
            }
        }
    }
    Line(Modifier.padding(horizontal = Side))
}

/** An Idea with its priority and the day it is on, and one tap to give it one. */
@Composable
fun IdeaRow(
    scope: TripScope,
    idea: Idea,
    onDay: () -> Unit,
    onOpen: () -> Unit,
) {
    val planned = idea.visits.filter { it.status == "planned" }.minByOrNull { it.date }
    val done =
        idea.visits
            .filter { it.status == "done" }
            .maxOfOrNull { it.date }
            .takeIf { planned == null }
    ListRow(
        placeName(idea.name, scope.localName(idea.place, idea.city?.lang)),
        meta =
            when {
                planned != null -> "on ${weekdayText(planned.date)}"
                done != null -> "done ${weekdayText(done)}"
                else -> idea.visitedText ?: idea.priority.replaceFirstChar(Char::uppercase)
            },
        faded = done != null,
        leading = { Symbol(categoryIcons[idea.category] ?: R.drawable.ic_attractions, tint = palette.muted) },
        trailing = {
            if (planned == null && done == null) {
                Action("Day", weight = Weight.TEXT, icon = R.drawable.ic_add, label = "Put ${idea.name} on a day") {
                    onDay()
                }
            }
        },
        onClick = onOpen,
    )
}
