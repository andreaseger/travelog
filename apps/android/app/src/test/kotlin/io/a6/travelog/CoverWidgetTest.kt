package io.a6.travelog

import android.app.Application
import android.app.job.JobScheduler
import android.appwidget.AppWidgetHostView
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.os.Looper
import android.view.View
import android.view.ViewGroup
import android.widget.ListView
import android.widget.TextView
import io.a6.travelog.cover.CoverState
import io.a6.travelog.cover.CoverSync
import io.a6.travelog.cover.CoverViews
import io.a6.travelog.cover.CoverWidget
import io.a6.travelog.cover.Page
import io.a6.travelog.data.DayPlan
import io.a6.travelog.data.DaySettings
import io.a6.travelog.data.Destination
import io.a6.travelog.data.Entry
import io.a6.travelog.data.Hop
import io.a6.travelog.data.Leg
import io.a6.travelog.data.LegSegment
import io.a6.travelog.data.Overview
import io.a6.travelog.data.Place
import io.a6.travelog.data.PlanItem
import io.a6.travelog.data.Ride
import io.a6.travelog.data.Segment
import io.a6.travelog.data.SelectedOption
import io.a6.travelog.data.Session
import io.a6.travelog.data.Stay
import io.a6.travelog.data.Stop
import io.a6.travelog.data.Trip
import io.a6.travelog.data.User
import io.a6.travelog.rules.Clock
import io.a6.travelog.rules.Cover
import io.a6.travelog.rules.coverOf
import io.a6.travelog.rules.journeysOf
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File
import java.time.Duration
import java.time.Instant

/**
 * The cover screen on a made-up Trip: a train on the 23rd at 18:24 in Osaka, a flight home on the 25th. The
 * widget is drawn by Android's own code; the pictures are in app/build/cover.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [36], application = Application::class, qualifiers = "w352dp-h339dp-xhdpi")
class CoverWidgetTest {
    private val context: Context = RuntimeEnvironment.getApplication()

    private fun visit(
        id: String,
        arrive: String,
        name: String,
        local: String,
        hop: Hop,
        status: String = "planned",
    ): PlanItem {
        val place =
            Place(
                id,
                "osaka",
                name,
                local,
                false,
                "temple",
                "want",
                60,
                null,
                34.65,
                135.51,
                "大阪市天王寺区1-11-18",
                "",
                emptyList(),
            )
        return PlanItem(id, "visit", arrive, 0, hop, null, entry = Entry(id, null, status, null, place))
    }

    private fun stay(name: String) =
        Stay(
            name,
            name,
            "Namba, Chuo-ku, Osaka",
            34.66,
            135.5,
            "2027-04-19",
            "2027-04-23",
            "15:00",
            "11:00",
            "booked",
            null,
            "",
        )

    private fun segment(
        id: String,
        mode: String,
        from: String,
        to: String,
        depart: String,
        arrive: String,
        date: String,
    ) = Segment(
        id,
        mode,
        if (mode == "flight") "Korean Air" else "JR",
        if (mode == "flight") "KE 9724" else "Special Rapid",
        from,
        null,
        null,
        null,
        to,
        null,
        null,
        null,
        date,
        depart,
        date,
        arrive,
        "12A",
        "4",
        "7",
        "DEMO42",
        "",
    )

    private val train = segment("train", "train", "Shin-Osaka", "Kyoto", "18:24", "18:52", "2027-04-23")
    private val flight = segment("flight", "flight", "KIX", "VIE", "11:05", "19:30", "2027-04-25")

    private fun leg(
        from: String,
        to: String?,
        segment: Segment,
        arriveTz: String,
    ) = with(segment) {
        Leg(
            "leg-$id",
            from,
            to,
            "",
            emptyList(),
            listOf(Ride("option-$id", mode, "booked", listOf(mode), listOf(id))),
            SelectedOption(listOf(LegSegment(id, departDate, departTime, arriveDate, arriveTime, arriveTz))),
        )
    }

    private fun city(
        id: String,
        name: String,
    ) = Destination(id, name, null, false, "ja", 34.69, 135.5, "Asia/Tokyo", 20)

    private val trip =
        Overview(
            Trip("trip", "Japan", "2027-04-19", "2027-04-25", "Vienna", "Europe/Vienna", listOf("ja"), ""),
            listOf(city("osaka", "Osaka"), city("kyoto", "Kyoto")),
            listOf(
                Stop("s1", 1, "osaka", "2027-04-19", "2027-04-23", 4, emptyList()),
                Stop("s2", 2, "kyoto", "2027-04-23", "2027-04-25", 2, emptyList()),
            ),
            listOf(leg("s1", "s2", train, "Asia/Tokyo"), leg("s2", null, flight, "Europe/Vienna")),
            emptyList(),
        )

    private fun visits(done: Int) =
        listOf(
            visit("castle", "10:00", "Osaka Castle", "大阪城", Hop("transit", 18, null, "google")),
            visit("market", "12:40", "Kuromon Market", "黒門市場", Hop("transit", 16, null, "google")),
            visit("temple", "14:10", "Shitenno-ji", "四天王寺", Hop("walk", 22, 1700.0, "google")),
            visit("tower", "15:45", "Shinsekai", "新世界", Hop("walk", 14, 1000.0, "google")),
        ).mapIndexed { i, it -> if (i < done) it.copy(entry = it.entry?.copy(status = "done")) else it }

    private fun ride(segment: Segment) =
        PlanItem(
            "segment:${segment.id}",
            "segment",
            segment.departTime,
            Clock.minutes(segment.arriveTime),
            null,
            null,
            segment = segment,
        )

    private fun day(
        date: String,
        done: Int,
    ): DayPlan? {
        val inn = stay("Namba Lantern Inn")
        val items =
            when (date) {
                "2027-04-21" -> {
                    listOf(PlanItem("stay:start", "stay", "09:00", 540, null, null, stay = inn)) + visits(done) +
                        PlanItem("stay:end", "stay", "18:00", 1080, null, null, stay = inn)
                }

                "2027-04-22" -> {
                    listOf(visit("himeji", "09:30", "Himeji Castle", "姫路城", Hop("transit", 60, null, "google")))
                }

                "2027-04-23" -> {
                    visits(done) + ride(train) +
                        PlanItem("checkIn", "checkIn", "19:10", 1150, null, null, stay = stay("Gion Machiya Stay"))
                }

                "2027-04-25" -> {
                    listOf(ride(flight))
                }

                else -> {
                    return null
                }
            }
        return DayPlan(date, items, emptyList(), "09:00", DaySettings(null, null))
    }

    private fun coverAt(
        time: String,
        done: Int = 2,
    ): Cover {
        val at = Instant.parse(time)
        return coverOf(trip, journeysOf(trip), day(Clock.now(trip, at).date, done), at)
    }

    @Test
    fun `a Segment takes over 90 minutes before it leaves, a flight 4 hours`() {
        // 16:53 and 16:54 in Japan.
        assertEquals(Cover.Next::class, coverAt("2027-04-23T07:53:00Z")::class)
        assertEquals(Cover.Leaving::class, coverAt("2027-04-23T07:54:00Z")::class)
        assertEquals("flight", (coverAt("2027-04-24T22:05:00Z") as Cover.Leaving).journey.segment.id)
        // Without anything before it, it is next however far away.
        assertEquals("train", (coverAt("2027-04-23T00:00:00Z", done = 4) as Cover.Leaving).journey.segment.id)
    }

    @Test
    fun `it is on the way until it arrives by the clock there`() {
        assertTrue(coverAt("2027-04-23T09:24:00Z") is Cover.Riding)
        assertTrue(coverAt("2027-04-23T09:51:59Z") is Cover.Riding)
        // Arrives 19:30 in Vienna, which is 17:30 UTC.
        assertTrue(coverAt("2027-04-25T17:29:00Z") is Cover.Riding)
        assertEquals(Cover.Tonight, coverAt("2027-04-25T17:30:00Z"))
    }

    @Test
    fun `what wasn't ticked off before the train is not next after it`() {
        assertEquals(Cover.Tonight, coverAt("2027-04-23T09:52:00Z", done = 2))
    }

    @Test
    fun `before the Trip, after it, and without the day`() {
        assertEquals(Cover.Before(9), coverAt("2027-04-10T10:00:00Z"))
        assertEquals(Cover.Over, coverAt("2027-04-27T10:00:00Z"))
        assertEquals(Cover.Unknown, coverAt("2027-04-20T10:00:00Z"))
    }

    // One view for all, as on the phone: what a page leaves behind mustn't show on the next.
    private val host by lazy { AppWidgetHostView(context) }
    private var drawn = 0

    private fun draw(
        name: String,
        time: String,
        page: Page = Page.Home,
        done: Int = 2,
    ): List<String> {
        val state = runBlocking { CoverState.Trip.of(trip, Instant.parse(time)) { day(it, done) } }
        val views = CoverViews(context).of(state, page)
        val before = host.getChildAt(0)
        // As the host does it: over what is there if it is the same layout.
        if (before != null && drawn == views.layoutId) {
            views.reapply(context, before)
        } else {
            host.removeAllViews()
            host.addView(views.apply(context, host))
            drawn = views.layoutId
        }
        val metrics = context.resources.displayMetrics
        val (width, height) = (352 * metrics.density).toInt() to (339 * metrics.density).toInt()
        repeat(2) {
            host.measure(
                View.MeasureSpec.makeMeasureSpec(width, View.MeasureSpec.EXACTLY),
                View.MeasureSpec.makeMeasureSpec(height, View.MeasureSpec.EXACTLY),
            )
            host.layout(0, 0, width, height)
        }
        val picture = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
        host.draw(Canvas(picture))
        File("build/cover").mkdirs()
        File("build/cover/$name.png").outputStream().use { picture.compress(Bitmap.CompressFormat.PNG, 100, it) }
        return wordsIn(host)
    }

    private fun wordsIn(view: View): List<String> =
        when {
            view.visibility != View.VISIBLE -> emptyList()
            view is TextView -> listOf(view.text.toString())
            view is ViewGroup -> (0 until view.childCount).flatMap { wordsIn(view.getChildAt(it)) }
            else -> emptyList()
        }

    private fun assertShows(
        shown: List<String>,
        vararg words: String,
    ) = assertEquals(emptyList<String>(), words.filter { it !in shown })

    @Test
    fun `every page says what it should`() {
        val noon = "2027-04-21T04:40:00Z"
        val first = draw("next", noon)
        assertShows(
            draw("next", noon),
            "Osaka · Wed 21 Apr",
            "Next up · 14:10",
            "Shitenno-ji  四天王寺",
            "22 min · 1.7 km",
            "Navigate",
            "Done",
            "Shinsekai",
            "Kuromon Market",
            "Namba Lantern Inn",
            "Fri 23 18:24 to Kyoto",
        )
        assertShows(draw("travel-day", "2027-04-23T04:44:00Z"), "18:24 · in 4 h 40", "Gion Machiya Stay")
        assertShows(
            draw("leaving", "2027-04-23T08:36:20Z"),
            "Leaves in 48 min",
            "18:24",
            "Shin-Osaka → Kyoto",
            "JR Special Rapid",
            "7",
            "4",
            "12A",
            "Navigate to Shin-Osaka",
            "Day Plan",
        )
        assertShows(draw("plan", "2027-04-23T08:36:00Z", Page.Plan), "Osaka Castle", "Shin-Osaka → Kyoto")
        assertShows(
            draw("riding", "2027-04-23T09:38:00Z"),
            "To Kyoto · Fri 23 Apr",
            "Arrives in 14 min",
            "18:52",
            "19:10 · Check in · Gion Machiya Stay",
            "Navigate to the Stay",
        )
        assertShows(draw("flight", "2027-04-24T22:55:00Z"), "Leaves in 3 h 10", "11:05", "KIX → VIE")
        assertShows(
            draw("tonight", "2027-04-21T09:00:00Z", done = 4),
            "Tonight",
            "Namba Lantern Inn",
            "Show driver",
            "Tomorrow",
            "Himeji Castle",
        )
        assertShows(
            draw("driver", noon, Page.Place("2027-04-21", "temple")),
            "四天王寺",
            "大阪市天王寺区1-11-18",
            "ここまでお願いします。",
            "Shitenno-ji",
            "Done",
        )
        assertShows(draw("driver-done", noon, Page.Place("2027-04-21", "castle")), "Not done")
        assertShows(draw("before", "2027-04-10T10:00:00Z"), "In 9 days", "Japan", "Starts Mon 19 Apr")
        // The first again: nothing of the others is left, and all that was hidden is back.
        assertEquals(first, draw("next-again", noon))
    }

    @Test
    fun `a row is tall enough for a finger, also in the dark`() {
        RuntimeEnvironment.setQualifiers("+night")
        draw("next-dark", "2027-04-21T04:40:00Z")
        val list = host.findViewById<ListView>(R.id.list)
        assertEquals((44 * context.resources.displayMetrics.density).toInt(), list.getChildAt(0).height)
    }

    @Test
    @Config(application = App::class)
    fun `Done on the cover is a change like one in the app`() {
        // The app as it was left: signed in, a Trip open, its answers on the phone, no server.
        val copies = File(context.filesDir, "copies").apply { mkdirs() }
        copies.resolve("trips_trip.json").writeText(Json.encodeToString(trip))
        copies.resolve("trips_trip_days_2027-04-21_refresh_routes.json").writeText(
            Json.encodeToString(day("2027-04-21", 2)),
        )
        val session = Session("http://localhost:1", "none", User("me", "me@example.com", "Me"))
        context
            .getSharedPreferences("travelog", Context.MODE_PRIVATE)
            .edit()
            .putString("session", Json.encodeToString(session))
            .putString("trip", "trip")
            .commit()
        (context as App).onCreate()
        val app = context.travelog
        val at = Instant.parse("2027-04-21T04:40:00Z")

        fun next() = ((runBlocking { CoverWidget.stateOf(app, at) } as CoverState.Trip).cover as Cover.Next).item.key
        assertEquals("temple", next())
        val done = Page.Mark("2027-04-21", "temple", "done")
        val tap =
            Intent(context, CoverWidget::class.java).setAction(CoverWidget.TAP).putExtra(CoverWidget.GO, done.text)
        repeat(2) {
            CoverWidget().onReceive(context, tap)
            // Long enough for the second one to do harm.
            repeat(60) {
                shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(10))
                Thread.sleep(5)
            }
        }
        // The second tap came before the widget was drawn again.
        assertEquals(listOf("Shitenno-ji: done"), app.writes.value.map { it.words })
        assertEquals("tower", next())
        // It is sent once there is a connection, also if the app is stopped before.
        val jobs = context.getSystemService(JobScheduler::class.java).allPendingJobs
        assertEquals(listOf(CoverSync::class.java.name), jobs.map { it.service.className })
        assertTrue(
            context.filesDir
                .resolve("outbox.json")
                .readText()
                .contains("temple"),
        )
    }

    @Test
    fun `where a tap leads survives the trip through an Intent`() {
        for (page in listOf(
            Page.Home,
            Page.Map,
            Page.Plan,
            Page.Place("2027-04-21", "segment:1"),
            Page.Mark("d", "k", "done"),
        )) {
            assertEquals(page, Page.of(page.text))
        }
        assertEquals(null, Page.of(null))
    }
}

private fun Clock.Companion.minutes(time: String) =
    io.a6.travelog.rules
        .minutesOf(time)
