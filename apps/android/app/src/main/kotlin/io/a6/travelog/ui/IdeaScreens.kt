package io.a6.travelog.ui

import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Text
import androidx.compose.material3.TextField
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.unit.dp
import androidx.core.net.toUri
import io.a6.travelog.R
import io.a6.travelog.data.Idea
import io.a6.travelog.data.IdeaFields
import io.a6.travelog.data.InboxItem
import io.a6.travelog.data.KeptWith
import io.a6.travelog.data.Paths
import io.a6.travelog.data.Plan
import io.a6.travelog.data.Write
import io.a6.travelog.rules.dayText
import io.a6.travelog.rules.with
import kotlinx.coroutines.launch
import kotlinx.serialization.builtins.ListSerializer

val categoryNames =
    mapOf(
        "food" to "Food",
        "cafe" to "Café",
        "bar" to "Bar",
        "temple" to "Temple",
        "museum" to "Museum",
        "park" to "Park",
        "hike" to "Hike",
        "diving" to "Diving",
        "beach" to "Beach",
        "viewpoint" to "Viewpoint",
        "shopping" to "Shopping",
        "activity" to "Activity",
        "photoSpot" to "Photo spot",
        "stay" to "Stay",
    )

val priorityNames = mapOf("must" to "Must", "want" to "Want", "maybe" to "Maybe")

/** What is typed about an Idea, before it is saved. */
private data class IdeaDraft(
    val name: String,
    /** Null leaves it to the place. */
    val category: String?,
    val priority: String,
    val notes: String,
    val destinationId: String?,
)

/** A new Idea from what was found, with a day when it was looked for on one. */
@Composable
fun NewIdeaScreen(
    scope: TripScope,
    page: Page.NewIdea,
) {
    val app = scope.app
    val isPlace = page.source.name == null
    val planner = rememberIdeaPlanner(scope, page.date ?: scope.now.date)

    suspend fun save(
        id: String,
        draft: IdeaDraft,
        date: String?,
    ): String? {
        val fields =
            IdeaFields(
                name = draft.name.ifEmpty { null },
                category = draft.category,
                priority = draft.priority,
                notes = draft.notes.ifEmpty { null },
                keptWith = if (isPlace) null else KeptWith(draft.destinationId),
            )
        val path = Paths.ideas(scope.tripId)
        val request = Plan.createIdea(scope.tripId, id, page.source, page.session, fields)
        app.change(request, touches = listOf(path))?.let { return it }
        val made = app.last(path, ListSerializer(Idea.serializer()))?.find { it.id == id }
        if (date != null && made != null) planner.plan(made, date) else app.say("${made?.name ?: "It"} is an Idea now")
        scope.pages.closeAll()
        return null
    }
    IdeaForm(
        scope,
        title = "New Idea",
        start = IdeaDraft(page.name, if (isPlace) null else "activity", "want", "", page.destinationId),
        isPlace = isPlace,
        // The server names it from the link.
        needsName = page.source.url == null,
        save = page.date?.let { "Add to ${dayText(it)}" } ?: "Save Idea",
        onSave = { id, draft -> save(id, draft, page.date) },
        orElse = if (page.date == null) null else "Idea only" to { id, draft -> save(id, draft, null) },
    )
}

@Composable
fun EditIdeaScreen(
    scope: TripScope,
    id: String,
) {
    val app = scope.app
    val answer by app.answer(Paths.ideas(scope.tripId), ListSerializer(Idea.serializer()), List<Idea>::with)
    val now = answer.value?.find { it.id == id }
    // What is changed is told from what was there when the form opened.
    var idea by remember { mutableStateOf(now) }
    if (idea == null) idea = now
    val before = idea
    if (before == null) {
        TopBar(app, "Edit Idea", scope.pages::close)
        if (answer.value == null && answer.pending) {
            Loading()
        } else {
            Empty("This Idea isn't here", answer.problem ?: "It may have been deleted.")
        }
        return
    }
    val touches =
        listOf(Paths.ideas(scope.tripId), Paths.trip(scope.tripId)) +
            before.visits.map { Paths.day(scope.tripId, it.date) }.distinct()
    var deleting by rememberSaveable { mutableStateOf(false) }
    IdeaForm(
        scope,
        title = "Edit Idea",
        start = before.run { IdeaDraft(name, category, priority, notes, destinationId) },
        isPlace = before.at != null,
        needsName = true,
        save = "Save",
        onSave = { _, draft ->
            val changed =
                IdeaFields(
                    name = draft.name.takeIf { it != before.name },
                    category = draft.category.takeIf { it != before.category },
                    priority = draft.priority.takeIf { it != before.priority },
                    notes = draft.notes.takeIf { it != before.notes },
                    keptWith = KeptWith(draft.destinationId).takeIf { it.id != before.destinationId },
                )
            val problem =
                if (changed == IdeaFields()) {
                    null
                } else {
                    app.change(Plan.updateIdea(scope.tripId, id, changed), touches = touches)
                }
            if (problem == null) scope.pages.close()
            problem
        },
    ) { busy -> Action("Delete Idea", weight = Weight.TEXT, enabled = !busy) { deleting = true } }
    if (deleting) {
        ConfirmDelete(
            "Delete ${before.name}?",
            if (before.visits.isEmpty()) {
                "Its notes and links go with it."
            } else {
                "Its notes and links go with it, and it is taken off ${before.visits.joinToString { dayText(it.date) }}."
            },
            onClose = { deleting = false },
        ) {
            val problem = app.change(Plan.deleteIdea(scope.tripId, id), touches = touches)
            if (problem == null) {
                app.say("${before.name} deleted")
                scope.pages.close()
            }
            problem
        }
    }
}

/** An Inbox item becomes an Idea; its link goes with it. */
@Composable
fun InboxIdeaScreen(
    scope: TripScope,
    itemId: String,
) {
    val app = scope.app
    val context = LocalContext.current
    val path = Paths.inbox(scope.tripId)
    val answer by app.answer(path, ListSerializer(InboxItem.serializer()), List<InboxItem>::with)
    var item by remember { mutableStateOf<InboxItem?>(null) }
    if (item == null) item = answer.value?.find { it.id == itemId }
    val from = item
    if (from == null) {
        TopBar(app, "New Idea", scope.pages::close)
        if (answer.pending) {
            Loading()
        } else {
            Empty(
                "This isn't in the Inbox",
                answer.problem ?: "It may have been deleted.",
            )
        }
        return
    }
    IdeaForm(
        scope,
        title = "New Idea",
        start =
            IdeaDraft(
                (from.title ?: from.text ?: from.url)
                    .orEmpty()
                    .lineSequence()
                    .first()
                    .take(200),
                "activity",
                "want",
                from.text.orEmpty(),
                from.destinationHintId,
            ),
        isPlace = false,
        needsName = true,
        save = "Make it an Idea",
        onSave = { id, draft ->
            val fields =
                draft.run { IdeaFields(name, category, priority, notes, KeptWith(destinationId)) }
            val problem =
                app.change(
                    Plan.convertInbox(scope.tripId, itemId, id, fields),
                    touches = listOf(path, Paths.ideas(scope.tripId)),
                )
            if (problem == null) {
                app.say("${draft.name} is an Idea now")
                scope.pages.close()
            }
            problem
        },
    ) { busy ->
        from.url?.let { url ->
            Action("Open the link", weight = Weight.TEXT) { context.open(url.toUri()) }
        }
        val coroutines = rememberCoroutineScope()
        Action("Delete", weight = Weight.TEXT, enabled = !busy, label = "Delete from the Inbox") {
            coroutines.launch {
                val problem = app.change(Plan.deleteInbox(scope.tripId, itemId), touches = listOf(path))
                if (problem == null) {
                    app.say("Deleted from the Inbox") {
                        app.write(Write.AddToInbox(newKey(), scope.tripId, from))
                    }
                    scope.pages.close()
                } else {
                    app.say(problem)
                }
            }
        }
    }
}

/** The fields of an Idea. What was typed stays when saving fails. */
@Composable
private fun IdeaForm(
    scope: TripScope,
    title: String,
    start: IdeaDraft,
    isPlace: Boolean,
    needsName: Boolean,
    save: String,
    /** Gets an id for a new Idea and says what went wrong. */
    onSave: suspend (id: String, IdeaDraft) -> String?,
    orElse: Pair<String, suspend (id: String, IdeaDraft) -> String?>? = null,
    more: (@Composable RowScope.(busy: Boolean) -> Unit)? = null,
) {
    var name by rememberSaveable { mutableStateOf(start.name) }
    var category by rememberSaveable { mutableStateOf(start.category) }
    var priority by rememberSaveable { mutableStateOf(start.priority) }
    var notes by rememberSaveable { mutableStateOf(start.notes) }
    var destinationId by rememberSaveable { mutableStateOf(start.destinationId) }
    val draft = IdeaDraft(name.trim(), category, priority, notes.trim(), destinationId)
    // The same Idea keeps its id, so trying again after a lost answer doesn't make a second one.
    val id = rememberSaveable(name, category, priority, notes, destinationId) { newKey() }
    var picking by rememberSaveable { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    var problem by rememberSaveable { mutableStateOf<String?>(null) }
    val coroutines = rememberCoroutineScope()

    fun submit(how: suspend (String, IdeaDraft) -> String?) {
        if (needsName && draft.name.isEmpty()) {
            problem = "Give the Idea a name."
            return
        }
        problem = null
        busy = true
        coroutines.launch {
            problem = how(id, draft)
            busy = false
        }
    }
    Column(Modifier.fillMaxSize()) {
        TopBar(scope.app, title, scope.pages::close)
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).navigationBarsPadding()) {
            TextField(
                name,
                { name = it },
                Modifier.fillMaxWidth().padding(horizontal = Side, vertical = 8.dp),
                enabled = !busy,
                label = { Text(if (needsName) "Name" else "Name (else as in the link)") },
                singleLine = true,
                keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
            )
            Field("Category", categoryNames[category] ?: "What the place is") { if (!busy) picking = "category" }
            if (!isPlace) {
                val destination = scope.trip.destinations.find { it.id == destinationId }
                Field("Keep with", destination?.name ?: "No Destination") { if (!busy) picking = "destination" }
            }
            Quiet("Priority", Modifier.padding(Side, 12.dp, Side, 4.dp))
            Row(Modifier.padding(horizontal = Side), Arrangement.spacedBy(8.dp)) {
                for ((value, label) in priorityNames) Option(label, value == priority) { if (!busy) priority = value }
            }
            TextField(
                notes,
                { notes = it },
                Modifier.fillMaxWidth().padding(horizontal = Side, vertical = 16.dp),
                enabled = !busy,
                label = { Text("Notes") },
                minLines = 3,
                keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
            )
            Column(Modifier.padding(horizontal = Side), Arrangement.spacedBy(8.dp)) {
                problem?.let { Problem(it) }
                Action(if (busy) "Saving…" else save, Modifier.fillMaxWidth(), Weight.PRIMARY, enabled = !busy) {
                    submit(onSave)
                }
                orElse?.let { (label, how) ->
                    Action(label, Modifier.fillMaxWidth(), enabled = !busy) { submit(how) }
                }
                more?.let { Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) { it(busy) } }
            }
        }
    }
    when (picking) {
        "category" -> {
            val none = if (start.category == null) mapOf(null to "What the place is") else emptyMap()
            val names = none + categoryNames
            PickSheet("Category", names, category, { picking = null }) { category = it }
        }

        "destination" -> {
            val names =
                mapOf<String?, String>(null to "No Destination") +
                    scope.trip.destinations.associate { it.id to it.name }
            PickSheet("Keep with", names, destinationId, { picking = null }) { destinationId = it }
        }
    }
}

/** A field whose value is picked from a list. */
@Composable
fun Field(
    label: String,
    value: String,
    onClick: () -> Unit,
) = ListRow(
    value,
    meta = label,
    trailing = { Symbol(R.drawable.ic_chevron_right, Modifier.padding(12.dp), tint = palette.muted) },
    onClick = onClick,
)

@Composable
private fun PickSheet(
    title: String,
    names: Map<out String?, String>,
    selected: String?,
    onClose: () -> Unit,
    onPick: (String?) -> Unit,
) = Sheet(onClose) {
    Heading(title, Modifier.padding(horizontal = Side).padding(bottom = 8.dp))
    for ((value, name) in names) {
        ListRow(
            name,
            Modifier.selectable(value == selected, role = Role.RadioButton) {
                onPick(value)
                onClose()
            },
            leading = categoryIcons[value]?.let { icon -> { Symbol(icon, tint = palette.muted) } },
            trailing =
                if (value == selected) {
                    ({ Symbol(R.drawable.ic_check, Modifier.padding(12.dp)) })
                } else {
                    null
                },
        )
    }
}

/** One of a few, all in sight; the ink line says which. */
@Composable
fun Option(
    label: String,
    selected: Boolean,
    onClick: () -> Unit,
) {
    val corner = RoundedCornerShape(4.dp)
    Box(
        Modifier
            .heightIn(min = 48.dp)
            .clip(corner)
            .border(if (selected) 2.dp else 1.dp, if (selected) palette.ink else palette.line, corner)
            .selectable(selected, role = Role.RadioButton, onClick = onClick)
            .padding(horizontal = 14.dp, vertical = 10.dp),
        Alignment.Center,
    ) {
        Text(
            label,
            style = Type.body,
            color = palette.ink,
            fontWeight = if (selected) FontWeight.SemiBold else null,
        )
    }
}

/** Asks before something is deleted that has no Undo. [delete] says what went wrong. */
@Composable
fun ConfirmDelete(
    title: String,
    text: String,
    onClose: () -> Unit,
    delete: suspend () -> String?,
) {
    var busy by remember { mutableStateOf(false) }
    var problem by remember { mutableStateOf<String?>(null) }
    val coroutines = rememberCoroutineScope()
    AlertDialog(
        onDismissRequest = onClose,
        confirmButton = {
            Action(if (busy) "Deleting…" else "Delete", weight = Weight.TEXT, enabled = !busy) {
                busy = true
                coroutines.launch {
                    problem = delete()
                    busy = false
                    if (problem == null) onClose()
                }
            }
        },
        dismissButton = { Action("Cancel", weight = Weight.TEXT, onClick = onClose) },
        title = { Text(title) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(text)
                problem?.let { Problem(it) }
            }
        },
        containerColor = palette.ground,
    )
}
