package io.a6.travelog.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.DatePicker
import androidx.compose.material3.DatePickerDefaults
import androidx.compose.material3.DatePickerDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Text
import androidx.compose.material3.TextField
import androidx.compose.material3.rememberDatePickerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.unit.dp
import androidx.core.net.toUri
import io.a6.travelog.R
import io.a6.travelog.data.EntryConflict
import io.a6.travelog.data.GeneratedTodo
import io.a6.travelog.data.Overview
import io.a6.travelog.data.Paths
import io.a6.travelog.data.Todo
import io.a6.travelog.data.Todos
import io.a6.travelog.data.Write
import io.a6.travelog.rules.Fix
import io.a6.travelog.rules.dayText
import io.a6.travelog.rules.daysFor
import io.a6.travelog.rules.destinationOf
import io.a6.travelog.rules.fixesFor
import io.a6.travelog.rules.moveTo
import io.a6.travelog.rules.plural
import io.a6.travelog.rules.rule
import io.a6.travelog.rules.stopOf
import io.a6.travelog.rules.stopsOn
import io.a6.travelog.rules.takeOff
import io.a6.travelog.rules.with

/** "2 Conflicts · 1 overdue · 5 to do", or that nothing is. */
fun Todos.words(today: String): String {
    val conflicts = generated.count { it.kind == "conflict" }
    val open = manual.filter { !it.done }
    val overdue = open.count { it.isOverdue(today) }
    val rest = generated.size - conflicts + open.size - overdue
    return listOfNotNull(
        plural(conflicts, "Conflict").takeIf { conflicts > 0 },
        "$overdue overdue".takeIf { overdue > 0 },
        "$rest to do".takeIf { rest > 0 },
    ).joinToString(" · ").ifEmpty { "Nothing to do" }
}

private fun Todo.isOverdue(today: String) = !done && due != null && due < today

/** What the route still needs, and what the user wrote down. */
@Composable
fun TodosScreen(scope: TripScope) {
    val app = scope.app
    val answer by app.answer(Paths.todos(scope.tripId), Todos.serializer(), Todos::with)
    var opened by rememberSaveable { mutableStateOf<String?>(null) }
    val todos = answer.value
    Column(Modifier.fillMaxSize()) {
        TopBar(app, "To-dos", scope.pages::back) {
            IconAction(R.drawable.ic_add, "Add a To-do") { scope.pages.open(Page.EditTodo()) }
        }
        if (todos == null) {
            if (answer.pending) Loading() else Empty("Can't load the To-dos", answer.problem.orEmpty())
            return@Column
        }
        if (todos.manual.isEmpty() && todos.generated.isEmpty()) {
            Empty("Nothing to do", "What the route still needs shows up here by itself.") {
                Action("Add a To-do", weight = Weight.PRIMARY) { scope.pages.open(Page.EditTodo()) }
            }
            return@Column
        }
        LazyColumn(Modifier.fillMaxSize().navigationBarsPadding()) {
            items(todos.generated.sortedBy { it.kind != "conflict" }, key = { it.key }) { todo ->
                val conflict = todo.kind == "conflict"
                ListRow(
                    todo.title,
                    onClick = { opened = todo.key },
                    leading = {
                        if (conflict) {
                            Symbol(R.drawable.ic_warning, label = "Conflict", tint = palette.problem)
                        } else {
                            Symbol(R.drawable.ic_flag, label = "Still to arrange", tint = palette.muted)
                        }
                    },
                )
            }
            val manual = todos.manual.sortedWith(compareBy({ it.done }, { it.due == null }, { it.due }))
            items(manual, key = { it.id }) { todo ->
                val overdue = todo.isOverdue(scope.now.date)
                val due = todo.due?.let { if (overdue) "Overdue since ${dayText(it)}" else "by ${dayText(it)}" }
                ListRow(
                    todo.title,
                    meta =
                        listOfNotNull(due.takeUnless { overdue }, todo.notes.ifBlank { null })
                            .joinToString(" · ")
                            .ifEmpty { null },
                    problem = due.takeIf { overdue },
                    faded = todo.done,
                    onClick = { scope.pages.open(Page.EditTodo(todo.id)) },
                    trailing = {
                        DoneBox(todo.title, todo.done) {
                            app.write(Write.TickTodo(newKey(), scope.tripId, todo.id, todo.title, it))
                        }
                    },
                )
            }
        }
    }
    val key = opened ?: return
    val todo = todos?.generated?.find { it.key == key }
    // Put right, here or elsewhere.
    LaunchedEffect(todo == null) { if (todo == null) opened = null }
    if (todo != null) FixSheet(scope, todo) { opened = null }
}

/** What can be done about a To-do of the route: the fixes, and where to look at it. */
@Composable
private fun FixSheet(
    scope: TripScope,
    todo: GeneratedTodo,
    onClose: () -> Unit,
) {
    val trip = scope.trip
    var dating by rememberSaveable { mutableStateOf(false) }
    if (dating) {
        TripDatesChange(scope, onClose)
        return
    }
    Sheet(onClose) {
        val change = rememberRouteChange(scope, also = listOf(Paths.todos(scope.tripId)))
        // One entry of several, by its id, and whether a day is picked for it.
        var entryId by rememberSaveable { mutableStateOf<String?>(null) }
        var moving by rememberSaveable { mutableStateOf(false) }

        fun run(fix: Fix) {
            val request = fix.request ?: return
            change.send(request, { false }) {
                val undo = fix.undo?.let { scope.app.undoBy(scope.tripId, it) } ?: scope.app.undoOf(scope.tripId, it)
                scope.app.say(fix.done, undo)
                if (change.isShown) onClose()
            }
        }
        val conflict = todo.conflict
        val entry = conflict?.entries?.find { it.id == entryId } ?: conflict?.entries?.singleOrNull()
        Column(Modifier.padding(horizontal = Side).padding(bottom = 8.dp), Arrangement.spacedBy(8.dp)) {
            Heading(if (entryId != null && entry != null) entry.name else todo.title)
            change.problem?.let { Problem(it) }
        }
        if (conflict != null && entry != null && moving) {
            MoveDays(scope, conflict, entry, change.busy) { run(trip.moveTo(listOf(entry), it)) }
            return@Sheet
        }
        val single = conflict?.entries?.size == 1
        val fixes =
            if (conflict != null && entry != null && !single) {
                listOf(trip.takeOff(conflict, listOf(entry)))
            } else {
                trip.fixesFor(todo)
            }
        val web = trip.webFix(todo)
        // Without a booking it is rather the Stay that follows the Stop.
        val webFirst = todo.rule == "stay-dates" && !trip.isBooked(todo.link.id)
        if (webFirst) web?.let { WebRow(scope, it) }
        for (fix in fixes) {
            Choice(fix.label, fix.effect, fix.request != null && !change.busy) { run(fix) }
        }
        if (conflict != null && entry != null) {
            if (trip.daysFor(entry, conflict.date).isNotEmpty()) {
                ListRow("Move to another day", onClick = { moving = true })
            }
            if (!single) return@Sheet
        }
        if (conflict != null) {
            if (!single) {
                Heading("One by one", Modifier.padding(Side, 24.dp, Side, 8.dp), Type.title)
                for (one in conflict.entries) ListRow(one.name, onClick = { entryId = one.id })
            }
            if (trip.days.any { it.date == conflict.date }) {
                ListRow("Open ${dayText(conflict.date)}", onClick = { scope.showDay(conflict.date) })
            }
            return@Sheet
        }
        when (todo.rule) {
            "night-gap" -> {
                val date = todo.key.substringAfter(':')
                ListRow("Add a Stop", onClick = {
                    onClose()
                    scope.pages.open(Page.NewStop(trip.stops.count { it.arriveDate <= date }))
                })
            }

            "leg-date" -> {
                if (fixes.isEmpty()) ListRow("Change the Trip's dates", onClick = { dating = true })
            }
        }
        val stop = trip.stopOf(todo)
        if (stop != null) {
            ListRow(
                "Open ${stop.number}  ${trip.destinationOf(stop)?.name.orEmpty()}",
                onClick = { scope.showStop(stop.id) },
            )
        }
        if (!webFirst) web?.let { WebRow(scope, it) }
    }
}

private fun Overview.isBooked(stayId: String) =
    stops.flatMap { it.stays }.any { it.id == stayId && it.bookingStatus == "booked" }

@Composable
private fun WebRow(
    scope: TripScope,
    fix: Pair<String, String>,
) {
    val context = LocalContext.current
    val (label, path) = fix
    ListRow(label, meta = "Opens in the browser", onClick = {
        scope.app.session.value
            ?.let { context.open("${it.server}/$path".toUri()) }
    })
}

/** What only the web can change so far, and where. */
private fun Overview.webFix(todo: GeneratedTodo): Pair<String, String>? {
    val id = todo.link.id
    return when (todo.rule) {
        "stop-no-stay", "stay-gap" -> {
            "Add a Stay" to "trips/${trip.id}/route?stop=$id&stay=new"
        }

        "stay-dates" -> {
            stopOf(todo)?.let {
                "Change the Stay's dates" to "trips/${trip.id}/route?stop=${it.id}&stay=$id&stayDates=true"
            }
        }

        else -> {
            legs
                .find { leg ->
                    leg.id == id ||
                        leg.selected
                            ?.segments
                            .orEmpty()
                            .any { it.id == id }
                }?.let { "Change the Leg" to "trips/${trip.id}/legs/${it.id}" }
        }
    }
}

@Composable
private fun MoveDays(
    scope: TripScope,
    conflict: EntryConflict,
    entry: EntryConflict.Entry,
    busy: Boolean,
    onPick: (String) -> Unit,
) {
    for (day in scope.trip.daysFor(entry, conflict.date)) {
        val names = scope.trip.stopsOn(day.date).mapNotNull { scope.trip.destinationOf(it)?.name }
        ListRow(
            dayText(day.date),
            meta = names.joinToString(" → ").ifEmpty { null },
            faded = busy,
            onClick = { if (!busy) onPick(day.date) },
        )
    }
}

/** Writes a To-do, or changes one, also offline. */
@Composable
fun EditTodoScreen(
    scope: TripScope,
    id: String?,
) {
    val app = scope.app
    val answer by app.answer(Paths.todos(scope.tripId), Todos.serializer(), Todos::with)
    // Null below as long as nothing was typed: then it is what the server has.
    val before = answer.value?.manual?.find { it.id == id }
    var title by rememberSaveable { mutableStateOf<String?>(null) }
    var notes by rememberSaveable { mutableStateOf<String?>(null) }
    var dated by rememberSaveable { mutableStateOf(false) }
    var date by rememberSaveable { mutableStateOf<String?>(null) }
    var picking by rememberSaveable { mutableStateOf(false) }
    var problem by rememberSaveable { mutableStateOf<String?>(null) }
    val due = if (dated) date else before?.due
    val hasTyped =
        (title != null && title != before?.title.orEmpty()) || (notes != null && notes != before?.notes.orEmpty())
    Unsaved(scope.pages, hasTyped)

    fun save() {
        val name = (title ?: before?.title.orEmpty()).trim()
        if (name.isEmpty()) {
            problem = "Say what there is to do."
            return
        }
        if (id != null && before == null) {
            problem = "This To-do isn't there any more."
            return
        }
        val old = before ?: Todo(newKey(), "", "", null, false)
        val typed = old.copy(title = name, notes = (notes ?: old.notes).trim())
        val new = if (dated) typed.copy(due = date, dueDate = date, dueRelative = null) else typed
        when {
            before == null -> app.write(Write.AddTodo(newKey(), scope.tripId, new))
            new != before -> app.write(Write.EditTodo(newKey(), scope.tripId, before, new))
        }
        scope.pages.close()
    }

    fun delete(todo: Todo) {
        app.write(Write.RemoveTodo(newKey(), scope.tripId, todo))
        app.say("${todo.title} deleted") {
            val back = Write.AddTodo(newKey(), scope.tripId, todo.copy(done = false))
            app.write(back)
            if (todo.done) app.write(Write.TickTodo(newKey(), scope.tripId, todo.id, todo.title, true))
        }
        scope.pages.close()
    }
    Column(Modifier.fillMaxSize()) {
        TopBar(app, if (id == null) "New To-do" else "Edit To-do", scope.pages::back)
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).navigationBarsPadding()) {
            Column(Modifier.padding(Side), Arrangement.spacedBy(12.dp)) {
                TextField(
                    title ?: before?.title.orEmpty(),
                    {
                        title = it.take(TITLE_MAX)
                        problem = null
                    },
                    Modifier.fillMaxWidth(),
                    label = { Text("What to do") },
                    keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
                )
                TextField(
                    notes ?: before?.notes.orEmpty(),
                    {
                        notes = it.take(NOTES_MAX)
                        problem = cutText(it, NOTES_MAX)
                    },
                    Modifier.fillMaxWidth(),
                    label = { Text("Notes") },
                    minLines = 2,
                    keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
                )
            }
            val moves = !dated && before?.dueRelative != null
            Field(if (moves) "Due, moves with the Trip" else "Due", due?.let(::dayText) ?: "Any time") {
                picking = true
            }
            Column(Modifier.padding(Side), Arrangement.spacedBy(12.dp)) {
                problem?.let { Problem(it) }
                Action("Save", Modifier.fillMaxWidth(), Weight.PRIMARY, onClick = ::save)
                if (before != null) Action("Delete To-do", weight = Weight.TEXT) { delete(before) }
            }
        }
    }
    if (picking) {
        DueDate(due, scope.now.date, { picking = false }) {
            dated = true
            date = it
            picking = false
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun DueDate(
    date: String?,
    today: String,
    onClose: () -> Unit,
    onPick: (String?) -> Unit,
) {
    val state = rememberDatePickerState(date?.let(::millisOf), initialDisplayedMonthMillis = millisOf(date ?: today))
    val colors = DatePickerDefaults.colors(containerColor = palette.ground)
    DatePickerDialog(
        onDismissRequest = onClose,
        confirmButton = {
            val picked = state.selectedDateMillis?.let(::dateOf)
            Action("Done", weight = Weight.TEXT, enabled = picked != null) { onPick(picked) }
        },
        dismissButton = {
            if (date != null) {
                Action("Any time", weight = Weight.TEXT) { onPick(null) }
            } else {
                Action("Cancel", weight = Weight.TEXT, onClick = onClose)
            }
        },
        colors = colors,
    ) {
        DatePicker(state, title = null, headline = null, showModeToggle = false, colors = colors)
    }
}

/** What the server takes. */
private const val TITLE_MAX = 200
private const val NOTES_MAX = 20_000
