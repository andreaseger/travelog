package io.a6.travelog.ui

import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import io.a6.travelog.data.Badge
import io.a6.travelog.data.DayPlan
import io.a6.travelog.data.Entry
import io.a6.travelog.data.Idea
import io.a6.travelog.data.Paths
import io.a6.travelog.data.Write
import io.a6.travelog.rules.dayText
import io.a6.travelog.rules.placedAfter
import io.a6.travelog.rules.with

/** Puts an Idea on a day, or moves the Visit it has. */
class IdeaPlanner(
    internal var scope: TripScope,
    private val date: String,
) {
    private var choosing by mutableStateOf<Idea?>(null)

    fun choose(idea: Idea) {
        choosing = idea
    }

    /** [planned] is the Visit it has on another day: it moves. */
    fun plan(
        idea: Idea,
        to: String,
        planned: Badge? = null,
        /** The key of the Visit it comes right after; otherwise it goes at the end of the day. */
        after: String? = null,
    ) {
        val app = scope.app
        val trip = scope.tripId

        fun dayOf(date: String) =
            app.last(Paths.day(trip, date), DayPlan.serializer())?.let { app.writes.value.fold(it, DayPlan::with) }

        fun orderOf(id: String) =
            after?.let { dayOf(to)?.placedAfter(id, it) }?.let { Write.Reorder(newKey(), trip, to, it) }
        if (planned != null) {
            // With its times, when the day it is on is here.
            val entry =
                dayOf(planned.date)
                    ?.items
                    ?.find { it.key == planned.entryId }
                    ?.entry
                    ?: Entry(planned.entryId, null, planned.status, null, idea.place)
            val move = Write.MoveVisit(newKey(), trip, planned.date, to, entry)
            app.write(*listOfNotNull(move, orderOf(entry.id)).toTypedArray())
            app.say("${idea.name} moved to ${dayText(to)}") {
                app.write(Write.MoveVisit(newKey(), trip, to, planned.date, entry))
            }
        } else {
            val id = newKey()
            val add = Write.AddVisit(newKey(), trip, to, id, idea.place)
            app.write(*listOfNotNull(add, orderOf(id)).toTypedArray())
            app.say("${idea.name} is on ${dayText(to)}") {
                app.write(Write.RemoveVisit(newKey(), trip, to, id, idea.name))
            }
        }
    }

    @Composable
    fun Overlays() {
        choosing?.let { idea ->
            Sheet({ choosing = null }) {
                Heading("${idea.name} on", Modifier.padding(horizontal = Side).padding(bottom = 8.dp))
                val planned = idea.visits.filter { it.status == "planned" }.minByOrNull { it.date }
                DayChoice(scope, without = planned?.date.orEmpty(), around = date, hours = idea.hours) {
                    choosing = null
                    plan(idea, it, planned)
                }
            }
        }
    }
}

@Composable
fun rememberIdeaPlanner(
    scope: TripScope,
    date: String,
) = remember(scope.tripId, date) { IdeaPlanner(scope, date) }.apply { this.scope = scope }
