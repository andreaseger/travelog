package io.a6.travelog.cover

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.content.Context
import android.content.Intent
import android.content.res.Configuration
import android.graphics.Bitmap
import android.net.Uri
import android.os.Bundle
import android.os.LocaleList
import android.text.SpannableStringBuilder
import android.text.Spanned
import android.text.style.ForegroundColorSpan
import android.text.style.LocaleSpan
import android.text.style.RelativeSizeSpan
import android.view.View
import android.widget.RemoteViews
import io.a6.travelog.MainActivity
import io.a6.travelog.R
import io.a6.travelog.data.DayPlan
import io.a6.travelog.data.FoundLines
import io.a6.travelog.data.Paths
import io.a6.travelog.data.Place
import io.a6.travelog.data.PlanItem
import io.a6.travelog.data.Stay
import io.a6.travelog.rules.Cover
import io.a6.travelog.rules.Journey
import io.a6.travelog.rules.LatLng
import io.a6.travelog.rules.after
import io.a6.travelog.rules.before
import io.a6.travelog.rules.dayText
import io.a6.travelog.rules.destinationOf
import io.a6.travelog.rules.driverLine
import io.a6.travelog.rules.durationText
import io.a6.travelog.rules.hopText
import io.a6.travelog.rules.isVisit
import io.a6.travelog.rules.languageAt
import io.a6.travelog.rules.minutesUntil
import io.a6.travelog.rules.plural
import io.a6.travelog.rules.shownLocalName
import io.a6.travelog.rules.stopsOn
import io.a6.travelog.rules.warningFor
import io.a6.travelog.rules.weekdayText
import io.a6.travelog.travelog
import io.a6.travelog.ui.DarkPalette
import io.a6.travelog.ui.LightPalette
import io.a6.travelog.ui.MapGround
import io.a6.travelog.ui.Marker
import io.a6.travelog.ui.Pin
import io.a6.travelog.ui.credit
import io.a6.travelog.ui.directionsLink
import io.a6.travelog.ui.mapPicture
import io.a6.travelog.ui.modeIcon
import io.a6.travelog.ui.stationLink
import kotlin.math.roundToInt

/** Draws the widget. Only the few kinds of views a widget may have: no Compose. */
class CoverViews(
    private val context: Context,
) {
    fun of(
        state: CoverState,
        page: Page,
    ): RemoteViews =
        when (state) {
            is CoverState.Message -> message(state.title, state.text)
            is CoverState.Trip -> Screen(state).of(page)
        }

    private fun message(
        title: String,
        text: String,
    ) = views(R.layout.cover_message) {
        setTextViewText(R.id.name, title)
        setTextViewText(R.id.sub, text)
        setOnClickPendingIntent(android.R.id.background, app())
    }

    /** Whether [of] has the picture of the map already. */
    fun hasMap(state: CoverState.Trip) = lastMap?.first == Screen(state).mapKey()

    /** The map page with its picture, or why there is none. */
    suspend fun map(
        state: CoverState.Trip,
        options: Bundle,
    ): RemoteViews {
        val metrics = context.resources.displayMetrics
        val screen = Screen(state)
        val key = screen.mapKey()

        fun size(
            option: String,
            otherwise: Int,
        ) = ((options.getInt(option).takeIf { it > 0 } ?: otherwise) * metrics.density).roundToInt()
        val app = context.travelog
        val layers = app.mapLayers.value
        val lines = screen.linesPath()?.let { app.current(it, FoundLines.serializer())?.lines }
        val picture =
            mapPicture(
                context,
                screen.markers(),
                screen.path(),
                MapGround((if (isDark()) DarkPalette else LightPalette).on(layers), layers, lines.orEmpty()),
                size(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 352),
                size(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 339) - (HEAD_DP * metrics.density).roundToInt(),
            )
        lastMap = picture?.let { key to it }
        return screen.map()
    }

    private fun isDark() =
        context.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK == Configuration.UI_MODE_NIGHT_YES

    private inner class Screen(
        private val state: CoverState.Trip,
    ) {
        private val trip = state.trip
        private val plan = state.plan
        private val leavesToday = state.coming?.segment?.departDate == state.date

        private val destination =
            trip.stopsOn(state.date).let { stops ->
                // On a Travel Day the one you leave, or Home, until you have left.
                val stop = if (leavesToday) stops.firstOrNull { it.arriveDate < state.date } else stops.lastOrNull()
                trip.destinationOf(stop)
            }
        private val city = destination?.name ?: trip.trip.homeName
        private val header = "$city · ${dayText(state.now.date)}"

        fun of(page: Page): RemoteViews =
            when (page) {
                Page.Map -> map("Drawing the map …")
                Page.Plan -> list()
                is Page.Place -> place(page) ?: home()
                Page.Home, is Page.Mark -> home()
            }

        private fun home(): RemoteViews =
            when (val cover = state.cover) {
                is Cover.Riding -> riding(cover.journey)
                is Cover.Leaving -> leaving(cover.journey)
                is Cover.Next -> next(cover.item)
                Cover.Tonight -> tonight()
                Cover.Unknown -> message("Today isn't on the phone", "Open Travelog with a connection once.")
                is Cover.Before -> before(cover.days)
                Cover.Over -> message(trip.trip.name, "This Trip is over.")
            }

        private fun next(item: PlanItem) =
            views(R.layout.cover_day) {
                val idea = item.entry?.idea
                head(header, R.drawable.ic_route, "Map", Page.Map)
                val time = item.arrive.take(5)
                setTextViewText(R.id.label, if (time.isEmpty()) "Next up" else "Next up · $time")
                setTextViewText(R.id.name, idea?.let(::nameOf))
                sub(item.hop?.let { hopText(it) }, item.hop?.mode, plan?.warningFor(item))
                // What is wrong can take two lines: closed, and late as well.
                setInt(R.id.sub, "setMaxLines", 2)
                show(R.id.top, true)
                show(R.id.buttons, true)
                go(R.id.top, Page.Place(state.date, item.key))
                button(
                    Button.MAIN,
                    "Navigate",
                    idea?.let { directionsLink(it.name, it.at, it.placeRef, item.hop?.mode) },
                )
                button(Button.SECOND, "Done", R.drawable.ic_check, Page.Mark(state.date, item.key, "done"))
                rows(plan?.after(item).orEmpty().map(::row) + plan?.before(item).orEmpty().map(::row))
                foot()
            }

        private fun tonight() =
            views(R.layout.cover_day) {
                val stay = state.stay
                head(header, R.drawable.ic_route, "Map", Page.Map)
                setTextViewText(R.id.label, if (stay == null) "Today" else "Tonight")
                setTextViewText(R.id.name, stay?.name ?: "Nothing left to do")
                sub(stay?.address, null)
                show(R.id.top, true)
                show(R.id.buttons, stay != null)
                if (stay == null) {
                    setOnClickPendingIntent(R.id.top, app())
                } else {
                    go(R.id.top, stayPage())
                    button(Button.MAIN, "Navigate", directionsLink(stay.name, stay.at, stay.placeRef))
                    button(Button.SECOND, "Show driver", R.drawable.ic_local_taxi, stayPage())
                }
                val tomorrow = state.tomorrow?.after(null).orEmpty()
                rows(
                    if (tomorrow.isEmpty()) {
                        emptyList()
                    } else {
                        listOf(titleRow("Tomorrow")) +
                            tomorrow.map { row(it, state.tomorrow) }
                    },
                )
                foot()
            }

        private fun before(days: Int) =
            views(R.layout.cover_day) {
                head(dayText(state.now.date))
                setTextViewText(R.id.label, "In ${plural(days, "day")}")
                setTextViewText(R.id.name, trip.trip.name)
                sub("Starts ${dayText(trip.trip.startDate)}", null)
                show(R.id.top, true)
                setOnClickPendingIntent(R.id.top, app())
                show(R.id.buttons, false)
                rows(plan?.after(null).orEmpty().map(::row))
                foot()
            }

        private fun leaving(journey: Journey) =
            views(R.layout.cover_leg) {
                val segment = state.segment
                head(header)
                val minutes = minutesUntil(journey.departs, state.at)
                val date = journey.segment.departDate
                val day = if (date == state.now.date) "" else " ${weekdayText(date)}"
                setTextViewText(
                    R.id.label,
                    if (minutes > 0) "Leaves$day in ${durationText(minutes)}" else "Leaves now",
                )
                setTextViewText(R.id.time, journey.segment.departTime.take(5))
                way(journey)
                facts(
                    "Platform" to segment?.platform,
                    "Car" to segment?.coach,
                    "Seat" to segment?.seat,
                    "Booking" to segment?.bookingRef,
                )
                show(R.id.buttons, segment != null)
                button(
                    Button.MAIN,
                    if (segment == null) "Navigate" else "Navigate to ${segment.fromCode ?: segment.fromName}",
                    segment?.let(::stationLink),
                )
                show(R.id.second, false)
                foot(leg = true)
            }

        private fun riding(journey: Journey) =
            views(R.layout.cover_leg) {
                head("To ${journey.to} · ${dayText(state.now.date)}")
                val minutes = minutesUntil(journey.arrives, state.at)
                setTextViewText(R.id.label, if (minutes > 0) "Arrives in ${durationText(minutes)}" else "Arrives now")
                setTextViewText(R.id.time, journey.segment.arriveTime.take(5))
                way(journey)
                // Of today's plan, or of the day it arrives on.
                val then =
                    listOfNotNull(plan, state.tomorrow)
                        .find { day -> day.date == journey.segment.arriveDate }
                        ?.let { day ->
                            val own = day.items.lastOrNull { it.segment?.id == journey.segment.id }
                            day.after(own).firstOrNull { it.kind != "note" }
                        }
                val words = then?.let { listOf(it.arrive.take(5), wordsOf(it)).filter(String::isNotEmpty) }
                facts("Then" to words?.joinToString(" · "))
                val link =
                    when {
                        then?.stay != null -> directionsLink(then.stay.name, then.stay.at, then.stay.placeRef)
                        then?.entry?.idea != null -> then.entry.idea.let { directionsLink(it.name, it.at, it.placeRef) }
                        else -> null
                    }
                show(R.id.buttons, link != null)
                button(Button.MAIN, if (then?.stay != null) "Navigate to the Stay" else "Navigate", link)
                show(R.id.second, false)
                foot(leg = true)
            }

        private fun RemoteViews.way(journey: Journey) {
            val segment = state.segment
            setTextViewText(
                R.id.name,
                segment?.let { "${it.fromCode ?: it.fromName} → ${it.toCode ?: it.toName}" } ?: "To ${journey.to}",
            )
            val service = listOfNotNull(segment?.carrier, segment?.number).joinToString(" ").ifEmpty { null }
            sub(service, journey.mode)
            setOnClickPendingIntent(R.id.top, app())
        }

        /** All of the day, from what is next on; for when a Segment has the first page. */
        private fun list() =
            views(R.layout.cover_day) {
                head(header, back = true)
                show(R.id.top, false)
                show(R.id.buttons, false)
                rows(plan?.after(null).orEmpty().map(::row))
                foot()
            }

        private fun place(page: Page.Place): RemoteViews? {
            val day = listOfNotNull(plan, state.tomorrow).find { it.date == page.date } ?: return null
            val item = day.items.find { it.key == page.key } ?: return null
            val idea = item.entry?.idea
            val stay = item.stay
            if (idea == null && stay == null) return null
            val lang = languageAt(trip, (idea ?: stay)?.at, idea?.destinationId)
            val name = idea?.name ?: stay?.name.orEmpty()
            val local = idea?.localName?.ifEmpty { null }
            return views(R.layout.cover_place) {
                head("Show driver", back = true)
                setTextViewText(R.id.name, (local ?: name).inLanguage(lang))
                val address = (idea?.address ?: stay?.address).orEmpty()
                setTextViewText(R.id.address, address.inLanguage(lang))
                show(R.id.address, address.isNotEmpty())
                setTextViewText(R.id.please, driverLine(lang).inLanguage(lang))
                setTextViewText(R.id.sub, name)
                show(R.id.sub, local != null)
                button(
                    Button.MAIN,
                    "Navigate",
                    idea?.let { directionsLink(it.name, it.at, it.placeRef, item.hop?.mode) }
                        ?: directionsLink(name, stay?.at, stay?.placeRef),
                )
                // Not on a day that is still to come.
                val tickable = idea != null && day.date == state.now.date
                show(R.id.second, tickable)
                if (tickable) {
                    val done = item.entry.status == "done"
                    button(
                        Button.SECOND,
                        if (done) "Not done" else "Done",
                        if (done) R.drawable.ic_close else R.drawable.ic_check,
                        Page.Mark(day.date, item.key, if (done) "planned" else "done"),
                    )
                }
            }
        }

        fun map(otherwise: String = "The map can't be drawn now. It needs a connection.") =
            views(R.layout.cover_map) {
                val picture = lastMap?.takeIf { it.first == mapKey() }?.second
                head(header, back = true)
                setImageViewBitmap(R.id.map, picture)
                setTextViewText(R.id.sub, otherwise)
                show(R.id.sub, picture == null)
                setTextViewText(R.id.credit, context.getString(context.travelog.mapLayers.value.credit))
                show(R.id.credit, picture != null)
            }

        /** Where the lines are that belong on the map. */
        fun linesPath() =
            destination
                ?.takeIf { context.travelog.mapLayers.value.transport }
                ?.let { Paths.transitLines(trip.trip.id, it.id) }

        /** With the age of the lines: a picture from before they came is drawn again. */
        fun mapKey() =
            listOf(
                markers(),
                path(),
                isDark(),
                context.travelog.mapLayers.value,
                linesPath()?.let(context.travelog::syncedAt),
            )

        fun markers(): List<Marker> {
            val next = (state.cover as? Cover.Next)?.item
            val stay = plan?.items?.firstNotNullOfOrNull { it.stay }
            return visits().mapIndexedNotNull { i, item ->
                val idea = item.entry?.idea
                val pin =
                    when {
                        item.entry?.status != "planned" -> Pin.DONE
                        item.key == next?.key -> Pin.NEXT
                        else -> Pin.PLANNED
                    }
                idea?.at?.let { Marker(idea.id, it, pin, idea.name, (i + 1).takeIf { pin != Pin.DONE }) }
            } +
                listOfNotNull(
                    stay?.at?.let {
                        Marker("stay", it, if (stay.bookingStatus == "booked") Pin.STAY else Pin.OPEN_STAY)
                    },
                )
        }

        /** From the Stay and back to it, as on Days. */
        fun path(): List<LatLng> {
            val stay = listOfNotNull(plan?.items?.firstNotNullOfOrNull { it.stay }?.at)
            val path = visits().filter { it.entry?.status != "skipped" }.mapNotNull { it.entry?.idea?.at }
            return if (path.isEmpty()) path else stay + path + stay
        }

        private fun visits() = plan?.items.orEmpty().filter { it.isVisit }

        // Pieces

        private fun RemoteViews.head(
            title: String,
            icon: Int? = null,
            label: String = "",
            to: Page = Page.Home,
            back: Boolean = false,
        ) {
            setTextViewText(R.id.title, title)
            setOnClickPendingIntent(R.id.title, app())
            show(R.id.corner, icon != null || back)
            if (icon != null || back) {
                setImageViewResource(R.id.corner, icon ?: R.drawable.ic_arrow_back)
                setContentDescription(R.id.corner, if (back) "Back" else label)
                go(R.id.corner, to)
            }
        }

        private fun RemoteViews.sub(
            text: String?,
            mode: String?,
            problem: String? = null,
        ) {
            setTextViewText(R.id.sub, problem ?: text)
            setColor(R.id.sub, "setTextColor", if (problem == null) R.color.muted else R.color.problem)
            show(R.id.sub_icon, mode != null && text != null)
            setImageViewResource(R.id.sub_icon, modeIcon(mode))
        }

        private fun RemoteViews.facts(vararg facts: Pair<String, String?>) {
            val filled = facts.filter { !it.second.isNullOrBlank() }
            for ((i, ids) in FACTS.withIndex()) {
                val fact = filled.getOrNull(i)
                show(ids.first, fact != null)
                setTextViewText(ids.second, fact?.first)
                setTextViewText(ids.third, fact?.second)
            }
        }

        private fun RemoteViews.foot(leg: Boolean = false) {
            val stay = state.stay
            val coming = state.coming
            show(R.id.foot, stay != null || coming != null || leg)
            show(R.id.foot_stay, stay != null)
            show(R.id.foot_way, coming != null || leg)
            if (stay != null) {
                setTextViewText(R.id.foot_stay_text, stay.name)
                go(R.id.foot_stay, stayPage())
            }
            if (leg) {
                setImageViewResource(R.id.foot_way_icon, R.drawable.ic_today)
                setTextViewText(R.id.foot_way_text, "Day Plan")
                go(R.id.foot_way, Page.Plan)
            } else if (coming != null) {
                setImageViewResource(R.id.foot_way_icon, modeIcon(coming.mode))
                setTextViewText(R.id.foot_way_text, wordsOf(coming))
                setOnClickPendingIntent(R.id.foot_way, app())
            }
        }

        private fun wordsOf(journey: Journey): String {
            val time = journey.segment.departTime.take(5)
            return if (journey.segment.departDate == state.now.date) {
                "$time · in ${durationText(minutesUntil(journey.departs, state.at))}"
            } else {
                "${weekdayText(journey.segment.departDate)} $time to ${journey.to}"
            }
        }

        private fun stayPage(): Page {
            val item = plan?.items?.lastOrNull { it.stay?.id == state.stay?.id }
            return Page.Place(state.date, item?.key.orEmpty())
        }

        private fun RemoteViews.rows(rows: List<RemoteViews>) {
            val items =
                RemoteViews.RemoteCollectionItems
                    .Builder()
                    .setHasStableIds(false)
                    .setViewTypeCount(1)
            rows.forEachIndexed { i, row -> items.addItem(i.toLong(), row) }
            setRemoteAdapter(R.id.list, items.build())
            // Each row fills in where it leads.
            setPendingIntentTemplate(
                R.id.list,
                PendingIntent.getBroadcast(
                    context,
                    0,
                    Intent(context, CoverWidget::class.java).setAction(CoverWidget.TAP),
                    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE,
                ),
            )
        }

        private fun row(
            item: PlanItem,
            day: DayPlan? = plan,
        ) = views(R.layout.cover_row) {
            val entry = item.entry
            val over = entry != null && entry.status != "planned"
            setTextViewText(R.id.row_time, item.arrive.take(5))
            setTextViewText(R.id.row_name, wordsOf(item))
            setColor(R.id.row_time, "setTextColor", if (over) R.color.muted else R.color.ink)
            setColor(R.id.row_name, "setTextColor", if (over) R.color.muted else R.color.ink)
            val icon =
                when {
                    item.stay != null -> R.drawable.ic_bed
                    item.segment != null -> modeIcon(item.segment.mode)
                    item.ride != null -> modeIcon(item.ride.modes.firstOrNull())
                    entry?.status == "done" -> R.drawable.ic_check
                    else -> null
                }
            show(R.id.row_time, true)
            show(R.id.row_icon, icon != null)
            if (icon != null) setImageViewResource(R.id.row_icon, icon)
            val leads = day != null && (item.stay != null || entry?.idea != null)
            val to = if (leads) Page.Place(day.date, item.key).text else null
            setOnClickFillInIntent(R.id.row, Intent().putExtra(CoverWidget.GO, to))
        }

        private fun titleRow(text: String) =
            views(R.layout.cover_row) {
                show(R.id.row_time, false)
                show(R.id.row_icon, false)
                setOnClickFillInIntent(R.id.row, Intent())
                setTextViewText(R.id.row_name, text)
                setColor(R.id.row_name, "setTextColor", R.color.muted)
            }

        private fun wordsOf(item: PlanItem): String {
            val segment = item.segment
            val stay: Stay? = item.stay
            return when {
                item.kind == "checkIn" -> "Check in · ${stay?.name}"
                item.kind == "checkOut" -> "Check out · ${stay?.name}"
                stay != null -> stay.name
                segment != null -> "${segment.fromName} → ${segment.toName}"
                item.ride != null -> "${item.ride.fromName} → ${item.ride.toName}"
                else -> item.entry?.idea?.name ?: item.entry?.note.orEmpty()
            }
        }

        /** The name, then the local one if the Trip shows it. */
        private fun nameOf(place: Place): CharSequence {
            val lang = languageAt(trip, place.at, place.destinationId)
            val local =
                shownLocalName(place.localName, place.localNameHidden, lang, trip.trip.localNames) ?: return place.name
            return SpannableStringBuilder(place.name).append("  ").apply {
                val start = length
                append(local.inLanguage(lang))
                setSpan(RelativeSizeSpan(0.75f), start, length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
                setSpan(
                    ForegroundColorSpan(context.getColor(R.color.muted)),
                    start,
                    length,
                    Spanned.SPAN_EXCLUSIVE_EXCLUSIVE,
                )
            }
        }
    }

    private enum class Button(
        val box: Int,
        val icon: Int,
        val text: Int,
    ) {
        MAIN(R.id.main, R.id.main_icon, R.id.main_text),
        SECOND(R.id.second, R.id.second_icon, R.id.second_text),
    }

    private fun views(
        layout: Int,
        fill: RemoteViews.() -> Unit,
    ) = RemoteViews(context.packageName, layout).apply(fill)

    private fun RemoteViews.button(
        button: Button,
        words: String,
        link: Uri?,
    ) {
        setTextViewText(button.text, words)
        show(button.box, link != null)
        if (link != null) setOnClickPendingIntent(button.box, open(link))
    }

    private fun RemoteViews.button(
        button: Button,
        words: String,
        icon: Int,
        to: Page,
    ) {
        setTextViewText(button.text, words)
        setImageViewResource(button.icon, icon)
        show(button.box, true)
        go(button.box, to)
    }

    /** Always said, one way or the other: Android draws over the views that are there from the page before. */
    private fun RemoteViews.show(
        view: Int,
        shown: Boolean,
    ) = setViewVisibility(view, if (shown) View.VISIBLE else View.GONE)

    private fun RemoteViews.go(
        view: Int,
        to: Page,
    ) = setOnClickPendingIntent(
        view,
        PendingIntent.getBroadcast(
            context,
            0,
            Intent(context, CoverWidget::class.java)
                .setAction(CoverWidget.TAP)
                // Android tells them apart by this, not by the extras.
                .setData(Uri.fromParts("travelog-cover", to.text, null))
                .putExtra(CoverWidget.GO, to.text),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        ),
    )

    // Neither says on which screen to open: Android takes the one that was tapped.

    private fun app() = activity(Intent(context, MainActivity::class.java))

    private fun open(link: Uri) = activity(Intent(Intent.ACTION_VIEW, link))

    private fun activity(intent: Intent) =
        PendingIntent.getActivity(
            context,
            0,
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )

    /** Chinese and Japanese draw some characters differently. */
    private fun String.inLanguage(lang: String?): CharSequence =
        if (lang == null) {
            this
        } else {
            SpannableStringBuilder(this).apply {
                setSpan(LocaleSpan(LocaleList.forLanguageTags(lang)), 0, length, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
            }
        }

    private companion object {
        const val HEAD_DP = 44

        /** The picture drawn last and what is on it: a minute later it is still the same. */
        var lastMap: Pair<Any, Bitmap>? = null
        val FACTS =
            listOf(
                Triple(R.id.fact1_box, R.id.fact1_label, R.id.fact1),
                Triple(R.id.fact2_box, R.id.fact2_label, R.id.fact2),
                Triple(R.id.fact3_box, R.id.fact3_label, R.id.fact3),
            )
    }
}
