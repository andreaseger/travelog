package io.a6.travelog.cover

import android.app.AlarmManager
import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.SystemClock
import android.util.Log
import io.a6.travelog.data.DayPlan
import io.a6.travelog.data.Overview
import io.a6.travelog.data.Paths
import io.a6.travelog.data.Travelog
import io.a6.travelog.data.TripSummary
import io.a6.travelog.data.Write
import io.a6.travelog.rules.Clock
import io.a6.travelog.rules.Cover
import io.a6.travelog.rules.with
import io.a6.travelog.travelog
import io.a6.travelog.ui.newKey
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.FlowPreview
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.debounce
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.serialization.builtins.ListSerializer
import java.time.Instant
import java.time.ZoneOffset

/**
 * What is next on the cover screen of a folded Galaxy Z Flip: today's plan, and the next Segment once it is close
 * (rules/Cover.kt). What is on it comes from the copies on the phone, so it is there offline too.
 *
 * A widget can't run code of its own: each tap comes in here as a broadcast and the whole of it is drawn again.
 * Android delivers the next tap only when this one is done, so nothing here waits for the network ([CoverSync])
 * or the map.
 */
class CoverWidget : AppWidgetProvider() {
    override fun onReceive(
        context: Context,
        intent: Intent,
    ) {
        when (intent.action) {
            TAP -> {
                val page = Page.of(intent.getStringExtra(GO)) ?: return
                work { tapped(context, page) }
            }

            CLOCK -> {
                work { draw(context) }
            }

            else -> {
                super.onReceive(context, intent)
            }
        }
    }

    override fun onUpdate(
        context: Context,
        manager: AppWidgetManager,
        ids: IntArray,
    ) = work { draw(context) }

    override fun onDisabled(context: Context) =
        context.getSystemService(AlarmManager::class.java).cancel(clock(context))

    private fun work(block: suspend () -> Unit) {
        val result = goAsync()
        scope.launch {
            try {
                block()
            } finally {
                // Null when a test calls it directly.
                result?.finish()
            }
        }
    }

    companion object {
        const val TAP = "io.a6.travelog.cover.TAP"
        const val GO = "go"
        private const val TAG = "Travelog"
        private const val CLOCK = "io.a6.travelog.cover.CLOCK"
        private const val MINUTE_MS = 60_000L
        private const val HOUR_MS = 60 * MINUTE_MS

        /** Then the widget is back on what is next: whoever takes the phone out again wants that. */
        private const val PAGE_MS = 10 * MINUTE_MS

        private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
        private val drawing = Mutex()
        private var mapping: Job? = null

        private var page: Page = Page.Home
        private var openedAt = 0L
        private var askedAt: Long? = null

        /** Draws it again whenever something changes while the app runs. */
        @OptIn(FlowPreview::class)
        fun follow(context: Context) {
            scope.launch {
                context.travelog.changes
                    .debounce(500)
                    .collect { draw(context) }
            }
        }

        private suspend fun tapped(
            context: Context,
            to: Page,
        ) {
            if (to is Page.Mark) mark(context, to)
            page = if (to is Page.Mark) Page.Home else to
            openedAt = SystemClock.elapsedRealtime()
            draw(context)
        }

        private suspend fun mark(
            context: Context,
            to: Page.Mark,
        ) {
            val app = context.travelog
            val tripId = tripOf(app, Instant.now())?.trip?.id ?: return
            val plan = app.current(Paths.day(tripId, to.date), DayPlan.serializer(), DayPlan::with) ?: return
            val entry = plan.items.find { it.key == to.key }?.entry ?: return
            // A second tap before the widget was drawn again.
            if (entry.status == to.status) return
            val name = entry.idea?.name ?: "Note"
            app.write(Write.SetStatus(newKey(), tripId, to.date, entry.id, name, to.status)).join()
            CoverSync.ask(context, send = true)
        }

        suspend fun draw(context: Context) =
            drawing.withLock {
                val manager = AppWidgetManager.getInstance(context)
                val ids = manager.getAppWidgetIds(ComponentName(context, CoverWidget::class.java))
                if (ids.isEmpty()) return@withLock
                // It also runs when the app starts, so what goes wrong here mustn't stop that.
                val state =
                    try {
                        drawOn(ids, manager, context)
                    } catch (e: CancellationException) {
                        throw e
                    } catch (e: Exception) {
                        Log.e(TAG, "The widget can't be drawn", e)
                        null
                    }
                val trip = state as? CoverState.Trip
                val cover = trip?.cover
                val far = trip == null || cover == Cover.Over || (cover is Cover.Before && cover.days > 1)
                setClock(
                    context,
                    if (trip?.counting == true) {
                        MINUTE_MS
                    } else if (far) {
                        HOUR_MS
                    } else {
                        PAGE_MS
                    },
                )
                if (trip != null) keepFresh(context, trip, if (far) 12 * HOUR_MS else HOUR_MS / 2)
            }

        private suspend fun drawOn(
            ids: IntArray,
            manager: AppWidgetManager,
            context: Context,
        ): CoverState {
            if (SystemClock.elapsedRealtime() - openedAt > PAGE_MS) page = Page.Home
            val views = CoverViews(context)
            val state = stateOf(context.travelog, Instant.now())
            manager.updateAppWidget(ids, views.of(state, page))
            mapping?.cancel()
            if (page == Page.Map && state is CoverState.Trip && !views.hasMap(state)) {
                mapping =
                    scope.launch {
                        try {
                            manager.updateAppWidget(ids, views.map(state, manager.getAppWidgetOptions(ids[0])))
                        } catch (e: CancellationException) {
                            throw e
                        } catch (e: Exception) {
                            Log.e(TAG, "The map can't be drawn", e)
                        }
                    }
            }
            return state
        }

        private fun keepFresh(
            context: Context,
            state: CoverState.Trip,
            every: Long,
        ) {
            val fetchedAt = context.travelog.syncedAt(Paths.day(state.trip.trip.id, state.date)) ?: 0
            if (System.currentTimeMillis() - fetchedAt < every) return
            // While the server gives no answer, not every minute either.
            val now = SystemClock.elapsedRealtime()
            if (askedAt.let { it != null && now - it < PAGE_MS }) return
            askedAt = now
            CoverSync.ask(context, send = false)
        }

        /**
         * Not one that wakes the phone: due while it sleeps, it goes off as soon as you take the phone out. That
         * is when the minutes have to be right.
         */
        private fun setClock(
            context: Context,
            every: Long,
        ) {
            val now = System.currentTimeMillis()
            // On the minute, as every clock.
            val then = now + every - now % MINUTE_MS
            context.getSystemService(AlarmManager::class.java).set(AlarmManager.RTC, then, clock(context))
        }

        private fun clock(context: Context) =
            PendingIntent.getBroadcast(
                context,
                0,
                Intent(context, CoverWidget::class.java).setAction(CLOCK),
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            )

        /** The Trip under way, also while you look at another one in the app; else the one opened last. */
        suspend fun tripOf(
            app: Travelog,
            at: Instant,
        ): Overview? {
            suspend fun read(id: String) = app.current(Paths.trip(id), Overview.serializer())

            fun Overview.isUnderWay() = Clock.now(this, at).date in trip.startDate..trip.endDate
            val opened = app.tripId.value?.let { read(it) }
            if (opened?.isUnderWay() == true) return opened
            // Somewhere it is a day earlier or later: the Trip itself says which it is there.
            val day = at.atZone(ZoneOffset.UTC).toLocalDate()
            val near = day.minusDays(1).toString()..day.plusDays(1).toString()
            return app
                .current(Paths.TRIPS, ListSerializer(TripSummary.serializer()))
                .orEmpty()
                .filter { it.startDate <= near.endInclusive && it.endDate >= near.start }
                .firstNotNullOfOrNull { trip -> read(trip.id)?.takeIf { it.isUnderWay() } } ?: opened
        }

        suspend fun stateOf(
            app: Travelog,
            at: Instant,
        ): CoverState {
            if (app.session.value == null) return CoverState.Message("Sign in", "Open Travelog on the main screen.")
            val trip =
                tripOf(app, at)
                    ?: return CoverState.Message("No Trip is open", "Open one in Travelog, then it is here.")
            return CoverState.Trip.of(trip, at) {
                app.current(Paths.day(trip.trip.id, it), DayPlan.serializer(), DayPlan::with)
            }
        }
    }
}
