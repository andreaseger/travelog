package io.a6.travelog.rules

import io.a6.travelog.data.DayPlan
import io.a6.travelog.data.PlanItem

val PlanItem.isEntry get() = kind == "visit" || kind == "note"
val PlanItem.isVisit get() = kind == "visit" && entry?.idea != null

/** Leaving the Stay, landing in the morning and coming back frame the day: nothing moves past them. */
val PlanItem.isFrame get() = key == "stay:start" || key == "stay:end" || kind == "arrival"

/**
 * The next thing to do: the first planned Visit or Segment after the last Visit done or skipped. A Segment that
 * has left by [now] is passed over.
 */
fun DayPlan.nextUp(now: Int): PlanItem? {
    val lastDone = items.indexOfLast { it.isVisit && it.entry?.status != "planned" }
    return items.drop(lastDone + 1).firstOrNull {
        when {
            it.isVisit -> true
            it.kind == "segment" -> it.leaveMinutes > now
            else -> false
        }
    }
}

/** The day's keys with an entry one place earlier (-1) or later (1), or null when it can't go there. */
fun DayPlan.moved(
    key: String,
    by: Int,
): List<String>? {
    val keys = items.map { it.key }
    val from = keys.indexOf(key)
    val to = from + by
    if (from < 0 || to !in keys.indices || items[to].isFrame) return null
    return keys.toMutableList().apply { add(to, removeAt(from)) }
}

/** The day's keys with an entry put right before or [after] the one at [other], or null when that changes nothing. */
fun DayPlan.movedNextTo(
    key: String,
    other: String,
    after: Boolean,
): List<String>? {
    val keys = items.map { it.key }
    val rest = items.filter { it.key != key }
    val at = rest.indexOfFirst { it.key == other }
    if (key !in keys || at < 0) return null
    val first = rest.indexOfFirst { !it.isFrame }.let { if (it < 0) rest.count { f -> f.key != "stay:end" } else it }
    val last = rest.size - rest.count { it.key == "stay:end" }
    val to = (if (after) at + 1 else at).coerceIn(first, maxOf(first, last))
    return rest
        .map { it.key }
        .toMutableList()
        .apply { add(to, key) }
        .takeIf { it != keys }
}

/** That the day runs later than it should. */
fun DayPlan.pastEnd() =
    warnings
        .firstOrNull { it.kind == "pastDayEnd" }
        ?.let { "Runs ${durationText(it.minutes)} past its end at ${settings.endTime}" }

/** The Stay you sleep in after this day. */
fun DayPlan.tonight() = items.lastOrNull { it.key == "checkIn" || it.key == "stay:end" }?.stay

/** Free time worth filling: shorter than this is only waiting. */
private const val GAP_MIN = 60

/** A day that ends before this still has its evening free. */
private const val EVENING = 19 * 60

/** Time without a plan right after a Visit. */
data class Gap(
    /** Until the next thing; null when nothing comes after it. */
    val minutes: Int?,
    /** When it starts, since midnight. */
    val from: Int,
)

/**
 * Where a day has room, by the key of the Visit it comes after: at least an hour before the next thing, or the
 * rest of a day that ends before the evening. Skipped Visits and notes without a fixed time take no time, and
 * without a place there is nothing to look around. The same as gaps.ts on the web.
 */
fun DayPlan.gaps(): Map<String, Gap> {
    val taken =
        items.filter {
            it.key != "stay:end" && it.entry?.status != "skipped" && (it.kind != "note" || it.anchor != null)
        }
    return taken
        .mapIndexedNotNull { i, item ->
            // Without times nothing is known, neither about it nor about what comes before it.
            if (!item.isVisit || item.entry?.idea?.at == null ||
                item.arriveMinutes == null
            ) {
                return@mapIndexedNotNull null
            }
            val next = taken.getOrNull(i + 1) ?: return@mapIndexedNotNull item.key to Gap(null, item.leaveMinutes)
            val arrive = next.arriveMinutes ?: return@mapIndexedNotNull null
            item.key to Gap(arrive - item.leaveMinutes - (next.hop?.minutes ?: 0), item.leaveMinutes)
        }.filter { (_, gap) -> if (gap.minutes == null) gap.from < EVENING else gap.minutes >= GAP_MIN }
        .toMap()
}

/** The day's keys with [key] right after the one at [other], wherever it is now; null when that isn't there. */
fun DayPlan.placedAfter(
    key: String,
    other: String,
): List<String>? {
    val keys = items.map { it.key }.filter { it != key }
    val at = keys.indexOf(other)
    return if (at < 0) null else keys.toMutableList().apply { add(at + 1, key) }
}

/** Where the Hop to an item starts, in words. */
fun DayPlan.startOfHop(item: PlanItem): String? =
    items.takeWhile { it.key != item.key }.reversed().firstNotNullOfOrNull {
        it.segment?.toName ?: it.ride?.toName ?: it.stay?.name
            ?: it.entry
                ?.takeIf { entry -> entry.status != "skipped" }
                ?.idea
                ?.name
    }

fun DayPlan.warningFor(item: PlanItem): String? {
    val late =
        warnings.firstOrNull { it.key == item.key }?.let { warning ->
            val late = durationText(warning.minutes)
            when (warning.kind) {
                "lateForAnchor" -> "Arrives $late late for ${item.anchor}"
                "pastDeadline" -> "Arrives $late after check-out time"
                else -> null
            }
        }
    return listOfNotNull(item.hoursProblem, late).joinToString(" · ").ifEmpty { null }
}
