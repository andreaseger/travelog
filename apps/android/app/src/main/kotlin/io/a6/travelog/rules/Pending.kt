package io.a6.travelog.rules

import io.a6.travelog.data.Badge
import io.a6.travelog.data.DayPlan
import io.a6.travelog.data.DaySettings
import io.a6.travelog.data.Entry
import io.a6.travelog.data.Idea
import io.a6.travelog.data.InboxItem
import io.a6.travelog.data.Overview
import io.a6.travelog.data.PlanItem
import io.a6.travelog.data.Todo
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
                val sorted = items.sortedBy { place[it.key] ?: Int.MAX_VALUE }.withFrame()
                // In another order the times say nothing about the room between two rows.
                if (sorted == items) this else copy(items = sorted.map { it.copy(arriveMinutes = null) })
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
            if (write.date == date) plus(write.entry) else this
        }

        is Write.AddNote -> {
            if (write.date == date) plus(write.entry) else this
        }

        is Write.EditEntry -> {
            copy(items = items.map { if (it.key == write.after.id) it.with(write) else it })
        }

        is Write.SetDay -> {
            if (write.date == date) copy(settings = settings.with(write)) else this
        }

        is Write.RemoveVisit -> {
            if (write.date == date) without(write.entryId) else this
        }

        is Write.AddToInbox, is Write.TickTodo, is Write.AddTodo, is Write.EditTodo, is Write.RemoveTodo -> {
            this
        }
    }

/** The new values where something was changed; the others may be newer on the server. */
private fun PlanItem.with(write: Write.EditEntry): PlanItem {
    val now = entry ?: return this
    val (before, after) = write.before to write.after

    fun <T> pick(of: (Entry) -> T) = if (of(after) != of(before)) of(after) else of(now)
    val changed =
        now.copy(
            note = pick { it.note },
            anchorTime = pick { it.anchorTime },
            durationMin = pick { it.durationMin },
            hopMode = pick { it.hopMode },
            hopMinutes = pick { it.hopMinutes },
        )
    // Whether the new times fit the opening hours is the server's to say.
    val fits = changed.anchorTime == now.anchorTime && changed.durationMin == now.durationMin
    val problem = hoursProblem.takeIf { fits }
    if (changed.anchorTime == now.anchorTime) return copy(entry = changed, hoursProblem = problem)
    return copy(
        entry = changed,
        hoursProblem = problem,
        anchor = changed.anchorTime,
        arrive = changed.anchorTime ?: arrive,
    )
}

/** The titles of the days, for where days are listed. */
fun Overview.with(write: Write): Overview =
    if (write is Write.SetDay && write.tripId == trip.id && write.after.title != write.before.title) {
        copy(days = days.map { if (it.date == write.date) it.copy(title = write.after.title) else it })
    } else {
        this
    }

private fun DaySettings.with(write: Write.SetDay): DaySettings {
    val (before, after) = write.before to write.after
    return DaySettings(
        if (after.startTime != before.startTime) after.startTime else startTime,
        if (after.endTime != before.endTime) after.endTime else endTime,
        if (after.title != before.title) after.title else title,
    )
}

private fun DayPlan.without(id: String) = copy(items = items.filter { it.key != id })

/** At the end of the day, before going back to the Stay. */
private fun DayPlan.plus(entry: Entry): DayPlan {
    if (items.any { it.key == entry.id }) return this
    val item =
        PlanItem(
            key = entry.id,
            kind = if (entry.idea == null) "note" else "visit",
            arrive = entry.anchorTime.orEmpty(),
            leaveMinutes = 0,
            arriveMinutes = null,
            hop = null,
            anchor = entry.anchorTime,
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

        is Write.Reorder, is Write.AddNote, is Write.EditEntry, is Write.SetDay,
        is Write.AddToInbox, is Write.TickTodo, is Write.AddTodo, is Write.EditTodo, is Write.RemoveTodo,
        -> {
            this
        }
    }
}

/** The newest is first. */
@JvmName("inboxWith")
fun List<InboxItem>.with(write: Write): List<InboxItem> =
    if (write is Write.AddToInbox && none { it.id == write.item.id }) listOf(write.item) + this else this

fun Todos.with(write: Write): Todos =
    when (write) {
        is Write.TickTodo -> {
            copy(manual = manual.map { if (it.id == write.todoId) it.copy(done = write.done) else it })
        }

        is Write.AddTodo -> {
            if (manual.any { it.id == write.todo.id }) this else copy(manual = manual + write.todo)
        }

        is Write.EditTodo -> {
            copy(manual = manual.map { if (it.id == write.after.id) it.with(write) else it })
        }

        is Write.RemoveTodo -> {
            copy(manual = manual.filter { it.id != write.todo.id })
        }

        else -> {
            this
        }
    }

/** The new values where something was changed; the others may be newer on the server. */
private fun Todo.with(write: Write.EditTodo): Todo {
    val (before, after) = write.before to write.after
    val dated = after.dueDate != before.dueDate || after.dueRelative != before.dueRelative
    return copy(
        title = if (after.title != before.title) after.title else title,
        notes = if (after.notes != before.notes) after.notes else notes,
        due = if (dated) after.due else due,
        dueDate = if (dated) after.dueDate else dueDate,
        dueRelative = if (dated) after.dueRelative else dueRelative,
    )
}
