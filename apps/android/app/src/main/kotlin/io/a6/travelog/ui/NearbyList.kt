package io.a6.travelog.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import io.a6.travelog.R
import io.a6.travelog.data.Idea
import io.a6.travelog.rules.Around
import io.a6.travelog.rules.distanceText
import io.a6.travelog.rules.textAt
import io.a6.travelog.rules.weekdayText

/** What else is around a day, by distance, each with one tap to put it there. */
@Composable
fun NearbyList(
    scope: TripScope,
    day: DayView,
    category: String?,
    onCategory: (String?) -> Unit,
    /** Goes back to looking around the day. */
    onAround: () -> Unit,
    onSelect: (String) -> Unit,
    onPlan: (Around) -> Unit,
) {
    // What is done is there to look up, not to go to.
    val open = day.spots.filter { it.done == null }.map { it.idea }
    val only = category.takeIf { open.any { it.category == category } }
    LazyColumn(Modifier.fillMaxSize(), rememberLazyListState()) {
        item("filters") {
            Categories(open, only, onCategory) {
                day.near?.let { NearChip(it, onAround) }
            }
        }
        items(day.spots.filter { only == null || it.idea.category == only }, key = { it.idea.id }) { spot ->
            SpotRow(scope, spot, day, { onSelect(spot.idea.id) }) { onPlan(spot) }
        }
        item("from") {
            Quiet(
                when {
                    day.spots.isEmpty() && day.around.isEmpty() -> {
                        "No Destination on this day."
                    }

                    day.spots.isEmpty() -> {
                        "No other Ideas around ${day.near?.name ?: day.around.last().name}. Add a place with +."
                    }

                    else -> {
                        day.nearestTo?.let { "Nearest to $it first" }.orEmpty()
                    }
                },
                Modifier.padding(Side),
            )
        }
        day.here.lastOrNull()?.let { city ->
            item("suggest") { SuggestIdeas(scope, city.id, Modifier.padding(Side, 0.dp, Side, Side)) }
        }
    }
}

/** The categories there are, the biggest first, to see only one. Nothing with a single one. */
@Composable
fun Categories(
    ideas: List<Idea>,
    only: String?,
    onOnly: (String?) -> Unit,
    before: (@Composable () -> Unit)? = null,
) {
    val counts = ideas.groupingBy { it.category }.eachCount()
    Row(
        Modifier.horizontalScroll(rememberScrollState()).padding(horizontal = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        before?.invoke()
        if (counts.size > 1) {
            for ((category, count) in counts.entries.sortedByDescending { it.value }) {
                val on = category == only
                Row(
                    Modifier
                        .clip(RoundedCornerShape(4.dp))
                        .background(if (on) palette.panel else palette.ground)
                        .toggleable(on, role = Role.Checkbox) { onOnly(category.takeIf { !on }) }
                        .heightIn(min = 48.dp)
                        .padding(horizontal = 8.dp),
                    Arrangement.spacedBy(6.dp),
                    Alignment.CenterVertically,
                ) {
                    Text(
                        categoryNames[category] ?: category,
                        style = Type.small,
                        color = palette.ink,
                        fontWeight = if (on) FontWeight.SemiBold else null,
                    )
                    Quiet("$count")
                }
            }
        }
    }
}

/** The place the list looks around; a tap goes back to the day. */
@Composable
private fun NearChip(
    idea: Idea,
    onClick: () -> Unit,
) = Row(
    Modifier
        .padding(vertical = 8.dp)
        .padding(start = 8.dp, end = 4.dp)
        .clip(RoundedCornerShape(4.dp))
        .background(palette.panel)
        .clickable(onClickLabel = "Show what is near the day instead", role = Role.Button, onClick = onClick)
        .heightIn(min = 40.dp)
        .padding(horizontal = 10.dp),
    Arrangement.spacedBy(6.dp),
    Alignment.CenterVertically,
) {
    Text(
        "Near ${idea.name}",
        Modifier.widthIn(max = 240.dp),
        palette.ink,
        style = Type.small,
        fontWeight = FontWeight.SemiBold,
        maxLines = 1,
        overflow = TextOverflow.Ellipsis,
    )
    Symbol(R.drawable.ic_close, size = 18.dp)
}

/** On a button: "Today", "Thu 23". */
fun TripScope.dayLabel(date: String) = if (date == now.date) "Today" else weekdayText(date)

@Composable
private fun SpotRow(
    scope: TripScope,
    spot: Around,
    of: DayView,
    onOpen: () -> Unit,
    onPlan: () -> Unit,
) {
    val (idea, planned, done, meters, from) = spot
    val day = scope.dayLabel(of.date)
    // With several places to count from, each says which it is near.
    val away = meters?.let { distanceText(it) + if (of.points.size > 1) " from ${from?.name}" else "" }
    ListRow(
        placeName(idea.name, scope.localName(idea.place, idea.city?.lang)),
        meta =
            listOfNotNull(
                away,
                when {
                    done != null -> "done ${weekdayText(done)}"
                    planned != null -> "on ${weekdayText(planned.date)}"
                    else -> idea.visitedText ?: idea.priority.replaceFirstChar(Char::uppercase)
                },
                idea.hours.textAt(of.date, scope.now).takeIf { done == null },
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
                    label = "${if (planned == null) "Add" else "Move"} ${idea.name} to $day",
                    onClick = onPlan,
                )
            }
        },
        onClick = onOpen,
    )
}
