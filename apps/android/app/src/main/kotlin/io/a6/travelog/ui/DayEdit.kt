package io.a6.travelog.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Text
import androidx.compose.material3.TextField
import androidx.compose.material3.TimePicker
import androidx.compose.material3.TimePickerDialog
import androidx.compose.material3.rememberTimePickerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.unit.dp
import io.a6.travelog.R
import io.a6.travelog.data.DayPlan
import io.a6.travelog.data.DaySettings
import io.a6.travelog.data.Entry
import io.a6.travelog.data.Paths
import io.a6.travelog.data.PlanItem
import io.a6.travelog.data.Write
import io.a6.travelog.rules.dayText
import io.a6.travelog.rules.destinationOf
import io.a6.travelog.rules.durationText
import io.a6.travelog.rules.hopText
import io.a6.travelog.rules.minutesOf
import io.a6.travelog.rules.stopsOn
import io.a6.travelog.rules.with
import java.util.Locale

private val hopModes = mapOf("walk" to "Walk", "transit" to "Transit", "taxi" to "Taxi", "car" to "Car")

private val durations =
    listOf(15, 30, 45, 60, 75, 90, 105, 120, 150, 180, 210, 240, 300, 360, 420, 480, 600, 720)
private val hopTimes = listOf(5, 10, 15, 20, 25, 30, 40, 50, 60, 75, 90, 120, 150, 180, 240, 300)

/** The times of a Visit or note and the way to it. Each choice is saved at once, also offline. */
@Composable
fun EntryTimes(
    item: PlanItem,
    /** The first of the day has no way to it. */
    hasHop: Boolean,
    save: (Entry) -> Unit,
) {
    val entry = item.entry ?: return
    val idea = entry.idea
    var picking by rememberSaveable { mutableStateOf<String?>(null) }

    fun close() {
        picking = null
    }
    when (picking) {
        "duration" -> {
            val none = if (idea != null) "${durationText(idea.durationMin)}, as the Idea says" else "No time of its own"
            MinutesList("How long", durations, entry.durationMin, none, ::close) { save(entry.copy(durationMin = it)) }
            return
        }

        "mode" -> {
            PickList("How to get here", mapOf<String?, String>(null to "Suggested") + hopModes, entry.hopMode) {
                save(entry.copy(hopMode = it))
                close()
            }
            return
        }

        "minutes" -> {
            MinutesList("How long the way takes", hopTimes, entry.hopMinutes, "Suggested", ::close) {
                save(entry.copy(hopMinutes = it))
            }
            return
        }
    }
    Heading(idea?.name ?: "Note", Modifier.padding(horizontal = Side).padding(bottom = 8.dp))
    Field("Fixed time, such as a booking", entry.anchorTime ?: "None") { picking = "time" }
    Field(
        "How long",
        (entry.durationMin ?: idea?.durationMin)?.let(::durationText) ?: "No time of its own",
    ) { picking = "duration" }
    if (idea != null && hasHop) {
        Field("How to get here", hopModes[entry.hopMode] ?: "Suggested") { picking = "mode" }
        Field(
            "How long the way takes",
            entry.hopMinutes?.let(::durationText)
                ?: item.hop?.let { "Suggested: ${hopText(it)}" }
                ?: "Suggested",
        ) { picking = "minutes" }
    }
    if (picking == "time") {
        TimeChoice(entry.anchorTime, item.arrive.take(5), "No fixed time", ::close) {
            save(entry.copy(anchorTime = it))
        }
    }
}

@Composable
private fun MinutesList(
    title: String,
    choices: List<Int>,
    selected: Int?,
    none: String,
    onClose: () -> Unit,
    onPick: (Int?) -> Unit,
) {
    // One that was set on the web may be none of these.
    val all = (choices + listOfNotNull(selected)).distinct().sorted()
    PickList(
        title,
        mapOf<String?, String>(null to none) + all.associate { "$it" to durationText(it) },
        selected?.toString(),
    ) {
        onPick(it?.toInt())
        onClose()
    }
}

/** A clock to pick a time on, starting at [time] or else at [near]. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun TimeChoice(
    time: String?,
    near: String,
    /** What the button says that takes the time away. */
    none: String,
    onClose: () -> Unit,
    onPick: (String?) -> Unit,
) {
    val start = remember { minutesOf(time ?: near.ifEmpty { "09:00" }) }
    val state = rememberTimePickerState(start / 60 % 24, start % 60, is24Hour = true)

    fun pick(value: String?) {
        onPick(value)
        onClose()
    }
    TimePickerDialog(
        onDismissRequest = onClose,
        title = {},
        confirmButton = {
            Action("Done", weight = Weight.TEXT) { pick("%02d:%02d".format(Locale.ROOT, state.hour, state.minute)) }
        },
        dismissButton = {
            if (time != null) {
                Action(none, weight = Weight.TEXT) { pick(null) }
            } else {
                Action("Cancel", weight = Weight.TEXT, onClick = onClose)
            }
        },
        containerColor = palette.ground,
    ) { TimePicker(state) }
}

/** What there is to do with a day as a whole: its title, a note, and when it starts and ends. */
@Composable
fun DaySheet(
    scope: TripScope,
    date: String,
    picture: PictureChange,
    onClose: () -> Unit,
) = Sheet(onClose) {
    val answer by scope.app.answer(Paths.day(scope.tripId, date), DayPlan.serializer(), DayPlan::with)
    var picking by rememberSaveable { mutableStateOf<String?>(null) }
    Heading(dayText(date), Modifier.padding(horizontal = Side).padding(bottom = 8.dp))
    ListRow("Write a note", leading = { Symbol(R.drawable.ic_edit) }, onClick = {
        onClose()
        scope.pages.open(Page.Note(date))
    })
    picture.FindRow(before = onClose)
    scope.trip.stopsOn(date).lastOrNull()?.let { stop ->
        ListRow(
            "All of ${scope.trip.destinationOf(stop)?.name.orEmpty()}",
            meta = "Its days, Stays, notes and Ideas",
            leading = { Symbol(R.drawable.ic_bed) },
            onClick = {
                onClose()
                scope.showStop(stop.id)
            },
        )
    }
    val plan = answer.value ?: return@Sheet
    val settings = plan.settings
    val (start, end) = settings
    val usual = "As usual"
    Field("Title of the day", settings.title ?: "None") { picking = "title" }
    Field(if (start == null) "Starts, as usual" else "Starts, only on this day", start ?: plan.start) {
        picking = "start"
    }
    Field("Should end by; you are warned when it runs later", end ?: "Any time") { picking = "end" }

    fun save(after: DaySettings) {
        if (after != settings) scope.app.write(Write.SetDay(newKey(), scope.tripId, date, settings, after))
    }
    when (picking) {
        "title" -> TitleDialog(settings.title, { picking = null }) { save(settings.copy(title = it)) }
        "start" -> TimeChoice(start, plan.start, usual, { picking = null }) { save(settings.copy(startTime = it)) }
        "end" -> TimeChoice(end, "21:00", "Any time", { picking = null }) { save(settings.copy(endTime = it)) }
    }
}

/** A few words for a day; none takes its title off. */
@Composable
private fun TitleDialog(
    title: String?,
    onClose: () -> Unit,
    onPick: (String?) -> Unit,
) {
    var text by rememberSaveable { mutableStateOf(title.orEmpty()) }

    fun done() {
        onPick(text.trim().ifEmpty { null })
        onClose()
    }
    AlertDialog(
        onDismissRequest = onClose,
        confirmButton = { Action("Done", weight = Weight.TEXT, onClick = ::done) },
        dismissButton = { Action("Cancel", weight = Weight.TEXT, onClick = onClose) },
        text = {
            TextField(
                text,
                { if (it.length <= TITLE_MAX || it.length < text.length) text = it },
                Modifier.fillMaxWidth(),
                label = { Text("Title of the day") },
                placeholder = { Text("Imperial core on foot") },
                singleLine = true,
                keyboardOptions =
                    KeyboardOptions(
                        capitalization = KeyboardCapitalization.Sentences,
                        imeAction = ImeAction.Done,
                    ),
                keyboardActions = KeyboardActions { done() },
            )
        },
        containerColor = palette.ground,
    )
}

/** Writes a note on a day, or changes one. It works offline, like everything on a day. */
@Composable
fun NoteScreen(
    scope: TripScope,
    page: Page.Note,
) {
    val app = scope.app
    val answer by app.answer(Paths.day(scope.tripId, page.date), DayPlan.serializer(), DayPlan::with)
    val before =
        answer.value
            ?.items
            ?.find { it.key == page.entryId }
            ?.entry
    // Null as long as nothing was typed: then it is what the server has.
    var typed by rememberSaveable { mutableStateOf<String?>(null) }
    var problem by rememberSaveable { mutableStateOf<String?>(null) }
    val text = typed ?: before?.note.orEmpty()
    Unsaved(scope.pages, typed != null && text != before?.note.orEmpty())

    fun save() {
        val note = text.trim()
        if (note.isEmpty()) {
            problem = "Write something first."
            return
        }
        when {
            page.entryId == null -> {
                val entry = Entry(newKey(), note, "planned", null, null)
                app.write(Write.AddNote(newKey(), scope.tripId, page.date, entry))
            }

            before == null -> {
                problem = "This note isn't on ${dayText(page.date)} any more."
                return
            }

            note != before.note -> {
                app.write(Write.EditEntry(newKey(), scope.tripId, page.date, before, before.copy(note = note)))
            }
        }
        scope.pages.close()
    }
    Column(Modifier.fillMaxSize()) {
        TopBar(app, "Note · ${dayText(page.date)}", scope.pages::back)
        Column(
            Modifier
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .navigationBarsPadding()
                .padding(Side),
            Arrangement.spacedBy(12.dp),
        ) {
            TextField(
                text,
                {
                    typed = it.take(NOTE_MAX)
                    problem = cutText(it, NOTE_MAX)
                },
                Modifier.fillMaxWidth(),
                label = { Text("Note") },
                minLines = 3,
                keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
            )
            problem?.let { Problem(it) }
            Action("Save", Modifier.fillMaxWidth(), Weight.PRIMARY, onClick = ::save)
        }
    }
}

/** Says so when not all of a [text] fits. */
fun cutText(
    text: String,
    max: Int,
) = "No more than ${"%,d".format(Locale.ENGLISH, max)} characters fit; the rest was cut.".takeIf { text.length > max }

/** What the server takes. */
private const val NOTE_MAX = 2000

/** What the server takes. Two titles that came together on one day can be longer: they get shorter, not cut. */
private const val TITLE_MAX = 120
