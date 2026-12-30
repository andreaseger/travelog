package io.a6.travelog.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.key
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import io.a6.travelog.R
import io.a6.travelog.data.Idea
import io.a6.travelog.rules.dayText
import io.a6.travelog.rules.distanceText
import io.a6.travelog.rules.durationText
import io.a6.travelog.rules.metersBetween

/**
 * One place picked on a day, under the map that shows where it is: go there, show it to a driver, tick it off,
 * look what else is near, or put it on another day.
 */
@Composable
fun PlaceCard(
    scope: TripScope,
    day: DayView,
    idea: Idea,
    actions: DayActions,
    planner: IdeaPlanner,
    onLookAround: () -> Unit,
) = key(idea.id) {
    val context = LocalContext.current
    val item = day.visits.find { it.entry?.idea?.id == idea.id }
    val spot = day.spotOf(idea)
    val from = spot?.from ?: day.points.singleOrNull()?.takeIf { it.id != idea.id }
    val at = idea.at
    val picture = rememberIdeaPicture(scope, idea)
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState())) {
        Column(Modifier.padding(horizontal = Side, vertical = 12.dp)) {
            Quiet(
                listOfNotNull(
                    categoryNames[idea.category],
                    priorityNames[idea.priority],
                    durationText(item?.entry?.durationMin ?: idea.durationMin),
                    item
                        ?.arrive
                        ?.take(5)
                        ?.ifEmpty { null }
                        ?.let { if (item.anchor != null) "fixed at $it" else "about $it" },
                    spot?.planned?.let { "on ${dayText(it.date)}" },
                    spot?.done?.let { "done ${dayText(it)}" },
                    idea.visitedText,
                ).joinToString(" · "),
            )
            if (from != null && at != null) Quiet("${distanceText(metersBetween(from.at, at))} from ${from.name}")
            item?.hoursProblem?.takeIf { item.entry?.status == "planned" }?.let { Problem(it) }
            Row(Modifier.padding(top = 12.dp), Arrangement.spacedBy(8.dp)) {
                Action("Navigate", Modifier.weight(1f), Weight.PRIMARY) {
                    context.open(directionsLink(idea.name, idea.at, idea.placeRef, item?.hop?.mode))
                }
                Action("Show driver", Modifier.weight(1f)) { actions.showDriver(idea.place) }
            }
            if (item == null) {
                Row(Modifier.padding(top = 8.dp), Arrangement.spacedBy(8.dp)) {
                    val icon = if (spot?.planned == null) R.drawable.ic_add else R.drawable.ic_event_repeat
                    Action(scope.dayLabel(day.date), Modifier.weight(1f), icon = icon) {
                        planner.plan(idea, day.date, spot?.planned, after = day.after)
                    }
                    Action("Another day", Modifier.weight(1f)) { planner.choose(idea) }
                }
            }
        }
        if (picture.shown == null) Line(Modifier.padding(horizontal = Side)) else picture.Cover(height = LowCover)
        val status = item?.entry?.status
        if (item != null && (status == "planned" || status == "done")) {
            ListRow(
                "Done",
                trailing = {
                    DoneBox(idea.name, status == "done") { actions.setStatus(item, if (it) "done" else "planned") }
                },
                onClick = { actions.setStatus(item, if (status == "done") "planned" else "done") },
            )
        }
        if (at != null) {
            ListRow(
                "What's near here",
                leading = { Symbol(R.drawable.ic_explore_nearby) },
                onClick = onLookAround,
            )
        }
        if (item != null && day.plan != null) {
            actions.VisitRows(day.plan, item)
        }
        ListRow(
            "Edit the Idea",
            leading = { Symbol(R.drawable.ic_edit) },
            onClick = { scope.pages.open(Page.EditIdea(idea.id)) },
        )
        if (picture.shown == null) picture.FindRow()
        ListRow(
            "Open in Google Maps",
            leading = { Symbol(R.drawable.ic_open_in_new) },
            onClick = { context.open(placeLink(idea.name, idea.at, idea.placeRef)) },
        )
        Column(Modifier.padding(horizontal = Side, vertical = 12.dp)) {
            IdeaText(scope, idea.place, idea.city?.lang, day.date, titled = false)
        }
        DocumentRows(scope, "idea", idea.id)
    }
    picture.Overlays()
}
