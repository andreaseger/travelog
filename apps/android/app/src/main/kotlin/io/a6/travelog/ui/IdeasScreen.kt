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
import io.a6.travelog.data.Idea
import io.a6.travelog.data.Paths
import io.a6.travelog.rules.PlacedArea
import io.a6.travelog.rules.byPriority
import io.a6.travelog.rules.sectionsOf
import io.a6.travelog.rules.textOf
import io.a6.travelog.rules.weekdayText
import io.a6.travelog.rules.with
import kotlinx.serialization.builtins.ListSerializer

/** Areas with up to this many Ideas that no Stop reaches are open from the start: they need a decision. */
private const val OPEN_IDEAS = 4

/**
 * Every Idea of the Trip by area: first the areas no Stop reaches, then what is near a Stop, then the Stops' own.
 * The same as the Ideas tab of the web's phone.
 */
@Composable
fun IdeasScreen(scope: TripScope) {
    val trip = scope.trip
    val answer by scope.app.answer(Paths.ideas(scope.tripId), ListSerializer(Idea.serializer()), List<Idea>::with)
    val planner = rememberIdeaPlanner(scope, scope.now.date)
    var category by rememberSaveable { mutableStateOf<String?>(null) }
    var openedId by rememberSaveable { mutableStateOf<String?>(null) }

    /** What was opened (true) or closed (false) by hand, as `key` or `!key`. */
    var turned by rememberSaveable { mutableStateOf(emptyList<String>()) }
    val all = answer.value
    Column(Modifier.fillMaxSize()) {
        TopBar(scope.app, "Ideas") {
            IconAction(R.drawable.ic_add, "Find or add a place") { scope.pages.open(Page.Search()) }
        }
        Line()
        if (all == null) {
            if (answer.pending) Loading() else Empty("The Ideas aren't on the phone", answer.problem.orEmpty())
            return@Column
        }
        if (all.isEmpty()) {
            Empty("No Ideas yet", "Collect places anywhere on your way. Each Stop shows the ones around it.") {
                Action("Find or add a place", weight = Weight.PRIMARY, icon = R.drawable.ic_search) {
                    scope.pages.open(Page.Search())
                }
            }
            return@Column
        }
        val only = category.takeIf { all.any { it.category == category } }
        val sections = remember(trip, all) { trip.sectionsOf(all) }

        fun shown(ideas: List<Idea>) = ideas.filter { only == null || it.category == only }.byPriority()

        fun isOpen(
            area: PlacedArea,
            byItself: Boolean,
        ) = when {
            area.area.key in turned -> true
            "!${area.area.key}" in turned -> false
            else -> byItself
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
                val open = isOpen(area, opens(area))
                val key = area.area.key
                item("area:$key") {
                    AreaRow(area.area.name, trip.textOf(area.place), ideas, open) {
                        turned = turned.filter { it != key && it != "!$key" } + if (open) "!$key" else key
                    }
                }
                if (open) rows(ideas)
            }
        }
        LazyColumn(Modifier.fillMaxSize()) {
            item("filters") { Categories(all, only, { category = it }) }
            areas(if (trip.stops.isEmpty()) "By area" else "Not near a Stop", sections.open) {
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
        }
    }
    planner.Overlays()
    all?.find { it.id == openedId }?.let { idea ->
        IdeaSheet(scope, idea, { planner.choose(idea) }) { openedId = null }
    }
}

@Composable
private fun AreaRow(
    name: String,
    place: String?,
    ideas: List<Idea>,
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
            if (!open && ideas.singleOrNull()?.name != name) {
                Quiet(ideas.joinToString { it.name }, maxLines = 1)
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
                else -> idea.priority.replaceFirstChar(Char::uppercase)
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
