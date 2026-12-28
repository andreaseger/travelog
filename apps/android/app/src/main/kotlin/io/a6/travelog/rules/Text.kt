package io.a6.travelog.rules

import io.a6.travelog.data.Hop
import io.a6.travelog.data.Idea
import java.text.Normalizer
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.util.Locale
import kotlin.math.roundToInt

// How the design language writes things: English, 24-hour clock, metric.

private val DAY = DateTimeFormatter.ofPattern("EEE d MMM", Locale.ENGLISH)
private val LONG_DAY = DateTimeFormatter.ofPattern("EEEE d MMMM", Locale.ENGLISH)
private val SHORT = DateTimeFormatter.ofPattern("d MMM", Locale.ENGLISH)
private val WEEKDAY = DateTimeFormatter.ofPattern("EEE d", Locale.ENGLISH)

/** `Tue 21 Apr` */
fun dayText(date: String): String = LocalDate.parse(date).format(DAY)

/** `Tue 21 Apr 2026`, for what is long ago. */
fun longDateText(date: String): String = "${dayText(date)} ${date.take(4)}"

/** `Tuesday 21 April` */
fun longDayText(date: String): String = LocalDate.parse(date).format(LONG_DAY)

/** `Tue 21` */
fun weekdayText(date: String): String = LocalDate.parse(date).format(WEEKDAY)

/** `19 – 26 Apr`, `28 Apr – 3 May` */
fun rangeText(
    from: String,
    to: String,
): String {
    val end = LocalDate.parse(to).format(SHORT)
    val start = LocalDate.parse(from)
    return "${if (from.take(7) == to.take(7)) start.dayOfMonth else start.format(SHORT)} – $end"
}

/** `2 h 35`, `2 h` or `35 min` */
fun durationText(minutes: Number): String {
    val m = minutes.toDouble().roundToInt().coerceAtLeast(0)
    return when {
        m < 60 -> "$m min"
        m % 60 == 0 -> "${m / 60} h"
        else -> "${m / 60} h ${(m % 60).toString().padStart(2, '0')}"
    }
}

/** `1.2 km` or `350 m` */
fun distanceText(meters: Double): String =
    when {
        meters < 1000 -> "${(meters / 10).roundToInt() * 10} m"
        meters < 100_000 -> "%.1f km".format(Locale.ENGLISH, meters / 1000)
        else -> "${(meters / 1000).roundToInt()} km"
    }

fun hopText(
    hop: Hop,
    from: String? = null,
) = listOfNotNull(
    durationText(hop.minutes) + if (from != null) " from $from" else "",
    hop.meters?.takeIf { hop.mode == "walk" && it > 0 }?.let(::distanceText),
    "estimate".takeIf { hop.source == "estimate" },
).joinToString(" · ")

fun plural(
    n: Int,
    word: String,
) = "$n $word${if (n == 1) "" else "s"}"

/** What another app shared, as the Inbox takes it. */
data class Shared(
    val url: String?,
    val title: String?,
    val text: String?,
)

private val LINK = Regex("""https?://[^\s<>"]+""", RegexOption.IGNORE_CASE)

/** Picks the link out of a share and keeps the words around it; null when nothing was shared. As share.ts. */
fun sharedItem(
    title: String?,
    text: String?,
): Shared? {
    val link = text?.let { LINK.find(it)?.value }?.trimEnd('.', ',', ';', ':', '!', '?', ')', ']')
    val rest = (if (link != null) text.replaceFirst(LINK, "") else text)?.trim()?.ifEmpty { null }
    val name = title?.trim()?.ifEmpty { null }?.takeIf { it != link && it != rest }
    return Shared(link, name, rest).takeIf { link != null || name != null || rest != null }
}

/** Whether [version] (2026.12.3) comes after the [installed] one. Never for a build that isn't a release. */
fun isNewer(
    version: String,
    installed: String,
): Boolean {
    val (new, old) = listOf(version, installed).map { it.split(".").map { part -> part.toIntOrNull() ?: return false } }
    if (new.size != 3 || old.size != 3) return false
    return compareValuesBy(new, old, { it[0] }, { it[1] }, { it[2] }) > 0
}

private val MARKS = Regex("\\p{M}+")

/** Without case and accents, as somebody types it in a hurry. */
internal fun plain(text: String) =
    Normalizer.normalize(text, Normalizer.Form.NFD).replace(MARKS, "").lowercase(Locale.ROOT)

/** The Ideas with every word of [typed] in their name, local name or notes; those with it in the name first. */
fun searchIdeas(
    ideas: List<Idea>,
    typed: String,
): List<Idea> {
    val has = matcher(typed)
    return ideas
        .filter { has(listOf(it.name, it.localName, it.notes)) }
        .sortedByDescending { has(listOf(it.name, it.localName)) }
}

/** Whether every word of [typed] is in some texts. */
internal fun matcher(typed: String): (List<String?>) -> Boolean {
    val words = plain(typed).split(Regex("\\s+")).filter { it.isNotEmpty() }
    return { texts -> plain(texts.joinToString(" ") { it.orEmpty() }).let { all -> words.all { it in all } } }
}
