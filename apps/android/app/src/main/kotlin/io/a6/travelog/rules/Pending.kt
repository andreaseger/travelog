package io.a6.travelog.rules

import io.a6.travelog.data.Badge
import io.a6.travelog.data.DayPlan
import io.a6.travelog.data.Entry
import io.a6.travelog.data.Idea
import io.a6.travelog.data.InboxItem
import io.a6.travelog.data.PlanItem
import io.a6.travelog.data.Todos
import io.a6.travelog.data.Write

// What the server said with one more change on top. Each may be on it already: the change goes away only after
// the server's own version of it is here, so doing it twice has to be the same as once.
//
// Times are not worked out again: they are the server's rules (packages/domain), and a changed day is back
// from there a moment later. Offline a new Visit has no time until then.

fun DayPlan.with(write: Write): DayPlan =
    when (write) {
        is Write.SetStatus -> {
            copy(
                items =
                    items.map {
                        if (it.key == write.entryId) it.copy(entry = it.entry?.copy(status = write.status)) else it
                    },
            )
        }

        is Write.Reorder -> {
            if (write.date == date) {
                // What isn't in the order is new since: it stays where it is, at the end.
                val place = write.ids.withIndex().associate { (i, id) -> id to i }
                copy(items = items.sortedBy { place[it.key] ?: Int.MAX_VALUE }.withFrame())
            } else {
                this
            }
        }

        is Write.MoveVisit -> {
            when (date) {
                write.to -> plus(write.entry)
                write.from -> without(write.entry.id)
                else -> this
            }
        }

        is Write.AddVisit -> {
            if (write.date == date) plus(Entry(write.entryId, null, "planned", null, write.idea)) else this
        }

        is Write.RemoveVisit -> {
            if (write.date == date) without(write.entryId) else this
        }

        is Write.AddToInbox, is Write.TickTodo -> {
            this
        }
    }

private fun DayPlan.without(id: String) = copy(items = items.filter { it.key != id })

/** At the end of the day, before going back to the Stay. */
private fun DayPlan.plus(entry: Entry): DayPlan {
    if (items.any { it.key == entry.id }) return this
    val item =
        PlanItem(
            key = entry.id,
            kind = if (entry.idea == null) "note" else "visit",
            arrive = "",
            leaveMinutes = 0,
            hop = null,
            anchor = null,
            entry = entry,
        )
    return copy(items = (items + item).withFrame())
}

private fun List<PlanItem>.withFrame(): List<PlanItem> {
    val (end, rest) = partition { it.key == "stay:end" }
    return rest + end
}

fun List<Idea>.with(write: Write): List<Idea> {
    fun change(
        entryId: String,
        ideaId: String? = null,
        badge: (Badge?) -> Badge?,
    ) = map { idea ->
        val old = idea.visits.find { it.entryId == entryId }
        if (old == null && idea.id != ideaId) return@map idea
        idea.copy(visits = idea.visits.filter { it.entryId != entryId } + listOfNotNull(badge(old)))
    }
    return when (write) {
        is Write.SetStatus -> {
            change(write.entryId) { it?.copy(status = write.status) }
        }

        is Write.MoveVisit -> {
            change(write.entry.id) { it?.copy(date = write.to) }
        }

        is Write.RemoveVisit -> {
            change(write.entryId) { null }
        }

        is Write.AddVisit -> {
            change(write.entryId, write.idea.id) { it ?: Badge(write.entryId, write.date, "planned") }
        }

        is Write.Reorder, is Write.AddToInbox, is Write.TickTodo -> {
            this
        }
    }
}

/** The newest is first. */
@JvmName("inboxWith")
fun List<InboxItem>.with(write: Write): List<InboxItem> =
    if (write is Write.AddToInbox && none { it.id == write.item.id }) listOf(write.item) + this else this

fun Todos.with(write: Write): Todos =
    if (write is Write.TickTodo) {
        copy(manual = manual.map { if (it.id == write.todoId) it.copy(done = write.done) else it })
    } else {
        this
    }
