package io.a6.travelog.rules

import io.a6.travelog.data.EntryConflict
import io.a6.travelog.data.GeneratedTodo
import io.a6.travelog.data.Overview
import io.a6.travelog.data.Plan
import io.a6.travelog.data.Stop
import io.a6.travelog.data.StopEnds
import io.a6.travelog.data.WriteRequest
import java.util.UUID
import kotlin.math.abs

// What puts a To-do of the route right in one tap, as on the web (features/route/GeneratedTodo.tsx, fixes.ts).

data class Fix(
    /** "Start the Stop on Mon 19 Apr" */
    val label: String,
    /** What else changes, or why it can't be done. */
    val effect: String?,
    val request: WriteRequest?,
    /** Said when it worked. */
    val done: String,
    /** What takes it back; null when the server's answer says it. */
    val undo: WriteRequest? = null,
)

/** The rule a To-do comes from: the start of its key. */
val GeneratedTodo.rule get() = key.substringBefore(':')

/** The Stop it is about, if it is about one. */
fun Overview.stopOf(todo: GeneratedTodo): Stop? =
    when (todo.link.type) {
        "stop" -> stops.find { it.id == todo.link.id }
        "stay" -> stops.find { stop -> stop.stays.any { it.id == todo.link.id } }
        else -> null
    }

/** The likely fix first. */
fun Overview.fixesFor(todo: GeneratedTodo): List<Fix> {
    todo.conflict?.let { return fixesFor(it) }
    return when (todo.rule) {
        "stay-dates" -> listOfNotNull(stayFix(todo.link.id))
        "leg-date" -> listOfNotNull(legFix(todo.link.id))
        "no-leg" -> listOf(addLeg(todo))
        else -> emptyList()
    }
}

private fun Overview.fixesFor(conflict: EntryConflict): List<Fix> {
    val entries = conflict.entries
    val visits = entries.filter { it.kind == "visit" }
    val day = dayText(conflict.date)
    val trip =
        conflict.dayTrip?.let {
            val from = nameOf(it.fromDestinationId)
            Fix(
                "It's a day trip from $from",
                "${if (visits.size == 1) "It stays" else "They stay"} on $day",
                Plan.acceptDayTrip(this.trip.id, visits.map { visit -> visit.id }, it.fromDestinationId),
                "Marked as a day trip from $from",
            )
        }
    val off = takeOff(conflict, entries)
    val move =
        conflict.moveTo?.let { to ->
            moveTo(entries, to.date).copy(
                label = "Move to ${nameOf(stops.find { it.id == to.stopId })}, ${dayText(to.date)}",
            )
        }
    return if (conflict.dayTrip?.likely == true) listOfNotNull(trip, move, off) else listOfNotNull(off, move, trip)
}

/** Takes some of the entries of a Conflict off their day. */
fun Overview.takeOff(
    conflict: EntryConflict,
    entries: List<EntryConflict.Entry>,
): Fix {
    val visits = entries.count { it.kind == "visit" }
    val effect =
        listOfNotNull(
            if (visits == 1) "The Visit stays as an Idea" else "The Visits stay as Ideas".takeIf { visits > 1 },
            "notes are deleted".takeIf { visits in 1..<entries.size } ?: "Notes are deleted".takeIf { visits == 0 },
        ).joinToString(", ")
    return Fix(
        if (entries.size == 1) "Take it off this day" else "Take all ${entries.size} off this day",
        effect,
        Plan.removeEntries(trip.id, entries.map { it.id }),
        "${wordsFor(entries)} taken off ${dayText(conflict.date)}",
    )
}

fun Overview.moveTo(
    entries: List<EntryConflict.Entry>,
    date: String,
) = Fix(
    "Move to ${dayText(date)}",
    null,
    Plan.moveEntries(trip.id, entries.map { it.id }, date),
    "${wordsFor(entries)} moved to ${dayText(date)}",
)

/** The days an entry can go to: a Visit to those of the Stops near it, a note to any. */
fun Overview.daysFor(
    entry: EntryConflict.Entry,
    without: String,
) = days.filter { day -> day.date != without && (entry.kind == "note" || day.stopIds.any { it in entry.stopIds }) }

private fun wordsFor(entries: List<EntryConflict.Entry>): String {
    entries.singleOrNull()?.let { return it.name }
    val visits = entries.count { it.kind == "visit" }
    return listOf(visits to "Visit", entries.size - visits to "note")
        .filter { it.first > 0 }
        .joinToString(" and ") { (n, word) -> plural(n, word) }
}

private fun Overview.nameOf(destinationId: String?) = destinations.find { it.id == destinationId }?.name ?: "?"

private fun Overview.nameOf(stop: Stop?) = nameOf(stop?.destinationId)

private fun Overview.addLeg(todo: GeneratedTodo): Fix {
    val (from, to) =
        todo.key
            .split(":")
            .drop(1)
            .map { end -> end.takeIf { it != "home" } }

    fun name(id: String?) = if (id == null) trip.homeName else nameOf(stops.find { it.id == id })
    val id = UUID.randomUUID().toString()
    return Fix(
        "Add the Leg",
        null,
        Plan.createLeg(trip.id, id, from, to),
        "Leg ${name(from)} → ${name(to)} added",
        Plan.deleteLeg(trip.id, id),
    )
}

/** Makes a Stay's Stop reach over the Stay: the end that sticks out, or both. */
fun Overview.stayFix(stayId: String): Fix? {
    val stop = stops.find { stop -> stop.stays.any { it.id == stayId } } ?: return null
    val stay = stop.stays.first { it.id == stayId }
    val (from, to) = stay.checkInDate to stay.checkOutDate
    val apart = to <= stop.arriveDate || from >= stop.departDate
    val early = apart || from < stop.arriveDate
    val late = apart || to > stop.departDate
    if (!early && !late) return null
    val label =
        when {
            early && late -> "Make the Stop ${rangeText(from, to)}"
            early -> "Start the Stop on ${dayText(from)}"
            else -> "End the Stop on ${dayText(to)}"
        }
    return stopFix(listOf(StopEnds(stop.id, from.takeIf { early }, to.takeIf { late })), label)
}

/**
 * Makes the Stops around a booked Leg follow it: the first ends when it departs, the next starts when it
 * arrives. Null for a Leg from Home, where the Trip's own dates decide.
 */
fun Overview.legFix(legId: String): Fix? {
    val leg = legs.find { it.id == legId }
    val from = stops.find { it.id == leg?.fromStopId } ?: return null
    val segments = leg?.selected?.segments.orEmpty()
    val (first, last) = (segments.firstOrNull() ?: return null) to segments.last()
    return stopFix(
        listOfNotNull(
            StopEnds(from.id, departDate = first.departDate),
            leg?.toStopId?.let { StopEnds(it, arriveDate = last.arriveDate) },
        ),
        "End ${nameOf(from)} on ${dayText(first.departDate)}",
    )
}

private fun Overview.stopFix(
    ends: List<StopEnds>,
    label: String,
): Fix {
    val (after, refused) = withEnds(ends)
    if (refused != null) return Fix(label, "Not possible: $refused", null, "")
    val main = stops.first { it.id == ends.first().id }
    val changed = stops.zip(after).filter { (old, new) -> old != new }
    val freed = openNights(after) - openNights(stops)
    val effect =
        (
            changed.filter { it.first.id != main.id }.map { (old, new) -> changeText(nameOf(old), old, new) } +
                listOfNotNull(
                    "a night is left without a Stop".takeIf { freed == 1 }
                        ?: "$freed nights are left without a Stop".takeIf { freed > 1 },
                )
        ).joinToString(", ").ifEmpty { null }
    val own = after.first { it.id == main.id }
    val now =
        when {
            own.arriveDate != main.arriveDate && own.departDate != main.departDate -> {
                "is now ${rangeText(own.arriveDate, own.departDate)}"
            }

            own.arriveDate != main.arriveDate -> {
                "now starts on ${dayText(own.arriveDate)}"
            }

            else -> {
                "now ends on ${dayText(own.departDate)}"
            }
        }
    return Fix(
        label,
        effect,
        Plan.setStopEnds(trip.id, ends),
        listOfNotNull("${nameOf(main)} $now", effect).joinToString(", "),
    )
}

/** "Onomichi ends a night earlier" */
private fun changeText(
    name: String,
    before: Stop,
    after: Stop,
): String {
    val arrive = daysBetween(before.arriveDate, after.arriveDate)
    val depart = daysBetween(before.departDate, after.departDate)
    if (arrive != 0 && depart != 0) return "$name is ${rangeText(after.arriveDate, after.departDate)}"
    val by = if (arrive != 0) arrive else depart
    val nights = if (abs(by) == 1) "a night" else "${abs(by)} nights"
    return "$name ${if (arrive != 0) "starts" else "ends"} $nights ${if (by < 0) "earlier" else "later"}"
}

/** Nights between the first and the last Stop that no Stop covers. */
private fun openNights(stops: List<Stop>): Int {
    var open = 0
    var end = stops.first().arriveDate
    for (stop in stops) {
        open += daysBetween(end, stop.arriveDate).coerceAtLeast(0)
        end = maxOf(end, stop.departDate)
    }
    return open
}

/**
 * The Stops with new dates, and why the server would refuse them: its `setStopDates` in resize.ts. A neighbour
 * gives way where it would overlap, and keeps its dates otherwise.
 */
private fun Overview.withEnds(ends: List<StopEnds>): Pair<List<Stop>, String?> {
    val after = stops.toMutableList()
    val given = ends.map { it.id }.toSet()
    for (end in ends) {
        val i = after.indexOfFirst { it.id == end.id }
        if (i < 0) return stops to "the Stop is gone"
        after[i] =
            after[i].copy(
                arriveDate = end.arriveDate ?: after[i].arriveDate,
                departDate = end.departDate ?: after[i].departDate,
            )
    }
    for ((i, old) in stops.withIndex()) {
        if (old.id !in given) continue
        val new = after[i]
        val before = after.getOrNull(i - 1)?.takeIf { it.id !in given }
        val next = after.getOrNull(i + 1)?.takeIf { it.id !in given }
        // Only an end that was moved pushes a neighbour.
        if (before != null && new.arriveDate < old.arriveDate && before.departDate > new.arriveDate) {
            after[i - 1] = before.copy(departDate = new.arriveDate)
        }
        if (next != null && new.departDate > old.departDate && next.arriveDate < new.departDate) {
            after[i + 1] = next.copy(arriveDate = new.departDate)
        }
    }
    val refused =
        stops.zip(after).filter { (old, new) -> old != new }.firstNotNullOfOrNull { (_, stop) ->
            val name = nameOf(stop)
            when {
                stop.arriveDate >= stop.departDate -> {
                    "$name would have no nights left"
                }

                stop.arriveDate < trip.startDate -> {
                    "the Trip starts on ${dayText(trip.startDate)}. Move its start first"
                }

                stop.departDate > trip.endDate -> {
                    "the Trip ends on ${dayText(trip.endDate)}. Move its end first"
                }

                else -> {
                    null
                }
            }
        }
    return after to refused
}
