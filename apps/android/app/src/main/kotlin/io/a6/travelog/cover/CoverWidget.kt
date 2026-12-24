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
import io.a6.travelog.data.Write
import io.a6.travelog.rules.with
import io.a6.travelog.travelog
import io.a6.travelog.ui.newKey
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.FlowPreview
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.debounce
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withTimeoutOrNull
import java.time.Instant

/**
 * Out now on the cover screen of a folded Galaxy Z Flip: today's plan, and the next Segment once it is close
 * (rules/Cover.kt). What is on it comes from the copies on the phone, so it is there offline too.
 *
 * A widget can't run code of its own: each tap comes in here as a broadcast and the whole of it is drawn again.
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
                work { refresh(context) }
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
    ) = work { refresh(context) }

    override fun onDisabled(context: Context) =
        context.getSystemService(AlarmManager::class.java).cancel(clock(context))

    /** Android gives a broadcast about ten seconds, and may stop the app right after it. */
    private fun work(block: suspend () -> Unit) {
        val result = goAsync()
        scope.launch {
            try {
                withTimeoutOrNull(WORK_MS) { block() }
            } finally {
                // Null when a test calls it directly.
                result?.finish()
            }
        }
    }

    companion object {
        const val TAP = "io.a6.travelog.cover.TAP"
        const val GO = "go"
        private const val CLOCK = "io.a6.travelog.cover.CLOCK"
        private const val WORK_MS = 9_000L
        private const val MINUTE_MS = 60_000L

        /** Then the widget is back on what is next: whoever takes the phone out again wants that. */
        private const val PAGE_MS = 10 * MINUTE_MS

        private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
        private val drawing = Mutex()

        private var page: Page = Page.Home
        private var openedAt = 0L
        private var syncedAt: Long? = null

        /** What the phone has first, then what the server says; that not every minute. */
        private suspend fun refresh(context: Context) {
            draw(context)
            val now = SystemClock.elapsedRealtime()
            if (syncedAt.let { it != null && now - it < CHECK_MS }) return
            syncedAt = now
            context.travelog.sync()
            draw(context)
        }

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
            if (to is Page.Mark) {
                mark(context.travelog, to)
                show(Page.Home)
                draw(context)
                context.travelog.sent()
            } else {
                show(to)
                draw(context)
            }
        }

        private fun show(to: Page) {
            page = to
            openedAt = SystemClock.elapsedRealtime()
        }

        private suspend fun mark(
            app: Travelog,
            to: Page.Mark,
        ) {
            val tripId = app.tripId.value ?: return
            val plan = app.current(Paths.day(tripId, to.date), DayPlan.serializer(), DayPlan::with) ?: return
            val entry = plan.items.find { it.key == to.key }?.entry ?: return
            // A second tap before the widget was drawn again.
            if (entry.status == to.status) return
            app.write(Write.SetStatus(newKey(), tripId, to.date, entry.id, entry.idea?.name ?: "Note", to.status))
        }

        suspend fun draw(context: Context) {
            val manager = AppWidgetManager.getInstance(context)
            val views = CoverViews(context)

            fun ids() = manager.getAppWidgetIds(ComponentName(context, CoverWidget::class.java))
            val state =
                drawing.withLock {
                    val ids = ids()
                    if (ids.isEmpty()) return
                    if (SystemClock.elapsedRealtime() - openedAt > PAGE_MS) page = Page.Home
                    val state = stateOf(context.travelog, Instant.now())
                    for (id in ids) manager.updateAppWidget(id, views.of(state, page))
                    setClock(context, if (state is CoverState.Trip && state.counting) MINUTE_MS else CHECK_MS)
                    state
                }
            if (page != Page.Map || state !is CoverState.Trip) return
            // Takes a moment, so not while anything else waits for it: you may have gone back meanwhile.
            for (id in ids()) {
                val picture = views.map(state, manager.getAppWidgetOptions(id)) ?: return
                if (page == Page.Map) manager.updateAppWidget(id, picture)
            }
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

        private const val CHECK_MS = 10 * MINUTE_MS

        private fun clock(context: Context) =
            PendingIntent.getBroadcast(
                context,
                0,
                Intent(context, CoverWidget::class.java).setAction(CLOCK),
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            )

        suspend fun stateOf(
            app: Travelog,
            at: Instant,
        ): CoverState {
            if (app.session.value == null) return CoverState.Message("Sign in", "Open Travelog on the main screen.")
            val tripId =
                app.tripId.value
                    ?: return CoverState.Message("No Trip is open", "Open one in Travelog, then it is here.")
            val trip =
                app.current(Paths.trip(tripId), Overview.serializer())
                    ?: return CoverState
                        .Message("This Trip isn't on the phone", "Open Travelog with a connection once.")
            return CoverState.Trip.of(trip, at) {
                app.current(Paths.day(tripId, it), DayPlan.serializer(), DayPlan::with)
            }
        }
    }
}
