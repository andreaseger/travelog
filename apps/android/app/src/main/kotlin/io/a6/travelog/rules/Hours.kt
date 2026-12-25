package io.a6.travelog.rules

import io.a6.travelog.data.OpenDay
import io.a6.travelog.data.PlaceHours
import java.time.LocalDate

// Opening hours in words, the same as packages/domain/src/rules/hours.ts: here too, to be right offline and as
// the day goes on. Both are tested with apps/server/test/android-api/hours-now.json. The server reads what the
// sources write and says what doesn't fit.

private const val DAY = 1440
const val HOURS_UNKNOWN = "Hours unknown"

private fun PlaceHours.on(date: String): OpenDay? {
    if (week == null) return null
    return days.find { it.date == date }
        ?: OpenDay(date, week.getOrNull(LocalDate.parse(date).dayOfWeek.value - 1), false)
}

private fun clock(minutes: Int) = if (minutes == DAY) "24:00" else "%02d:%02d".format(minutes % DAY / 60, minutes % 60)

private fun isAllDay(span: List<Int>) = span[0] == 0 && span[1] == DAY

private fun spansText(open: List<List<Int>>) =
    when {
        open.isEmpty() -> "closed"
        open.any(::isAllDay) -> "open 24 hours"
        else -> open.joinToString(", ") { (from, to) -> "${clock(from)}–${clock(to)}" }
    }

/** Closed all day, and certain: neither unknown nor a public holiday that may differ. */
fun PlaceHours?.isClosedOn(date: String) = this?.on(date)?.let { !it.holiday && it.open?.isEmpty() == true } ?: false

/** The hours of one day: "09:00–17:00", "Closed", "Public holiday, usually closed", "Hours unknown". */
fun PlaceHours?.textOn(date: String): String {
    val day = this?.on(date)
    val text = day?.open?.let(::spansText) ?: return HOURS_UNKNOWN
    return if (day.holiday) "Public holiday, usually $text" else text.replaceFirstChar(Char::uppercase)
}

/** The hours of a day as they matter now, when that is today: "Open until 17:00", "Opens at 09:00". */
fun PlaceHours?.textAt(
    date: String,
    now: Clock,
): String {
    if (date != now.date) return textOn(date)
    // Still open from last night.
    val yesterday = this?.on(LocalDate.parse(date).minusDays(1).toString())?.takeIf { !it.holiday }
    yesterday?.open?.find { now.minutes < it[1] - DAY }?.let { return "Open until ${clock(it[1])}" }
    val today = this?.on(date)
    val open = today?.open
    if (open == null || today.holiday) return textOn(date)
    val span = open.find { (from, to) -> now.minutes in from until to }
    val next = open.find { it[0] > now.minutes }
    // Through the night, and only closed in the morning.
    val tomorrow =
        this
            ?.on(LocalDate.parse(date).plusDays(1).toString())
            ?.takeIf { span?.get(1) == DAY && !it.holiday }
    val until = tomorrow?.open?.find { it[0] == 0 && !isAllDay(it) } ?: span
    return when {
        open.isEmpty() -> "Closed today"
        open.any(::isAllDay) -> "Open 24 hours"
        until != null -> "Open until ${clock(until[1])}" + next?.let { ", again from ${clock(it[0])}" }.orEmpty()
        next != null -> "Opens at ${clock(next[0])}"
        else -> "Closed since ${clock(open.last()[1])}"
    }
}
