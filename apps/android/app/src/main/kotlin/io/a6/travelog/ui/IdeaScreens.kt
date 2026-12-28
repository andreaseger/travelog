package io.a6.travelog.ui

import androidx.compose.foundation.background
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
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Checkbox
import androidx.compose.material3.Text
import androidx.compose.material3.TextField
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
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
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.unit.dp
import androidx.core.net.toUri
import io.a6.travelog.R
import io.a6.travelog.data.Destination
import io.a6.travelog.data.Idea
import io.a6.travelog.data.IdeaFields
import io.a6.travelog.data.InboxItem
import io.a6.travelog.data.KeptWith
import io.a6.travelog.data.Own
import io.a6.travelog.data.Paths
import io.a6.travelog.data.Plan
import io.a6.travelog.data.SharedIdea
import io.a6.travelog.data.Travelog
import io.a6.travelog.data.Write
import io.a6.travelog.data.json
import io.a6.travelog.rules.dayText
import io.a6.travelog.rules.with
import kotlinx.coroutines.launch
import kotlinx.serialization.Serializable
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

/** What the server takes. */
const val NAME_MAX = 200

/** What is typed about an Idea, before it is saved. */
@Serializable
private data class IdeaDraft(
    val name: String,
    /** Null leaves it to the place. */
    val category: String?,
    val priority: String,
    val notes: String,
    val destinationId: String?,
    /** Whether the notes and the duration are only for this Trip. */
    val own: Boolean = false,
) {
    /** Only what is different from [before]. */
    fun changedFrom(
        before: IdeaDraft,
        durationMin: Int? = null,
    ) = IdeaFields(
        name = name.takeIf { it != before.name },
        category = category.takeIf { it != before.category },
        priority = priority.takeIf { it != before.priority },
        notes = notes.takeIf { it != before.notes && !own && !before.own },
        keptWith = KeptWith(destinationId).takeIf { it.id != before.destinationId },
        own =
            when {
                own && (!before.own || notes != before.notes) -> Own(notes, durationMin)
                !own && before.own -> Own()
                else -> null
            },
    )
}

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
        val request = Plan.createIdea(scope.tripId, id, page.source, page.session, fields)
        val made = app.keepIdea(scope.tripId, id, request, fields)
        made.problem?.let { return it }
        val idea = made.idea
        when {
            date == null -> app.say("${idea?.name ?: "It"} is an Idea now")
            idea != null -> planner.plan(idea, date, after = page.after)
            else -> app.say("It is an Idea now, without a day")
        }
        scope.pages.closeAll()
        return null
    }
    IdeaForm(
        app,
        scope.pages,
        scope.trip.destinations,
        title = "New Idea",
        start = IdeaDraft(page.name, if (isPlace) null else "activity", "want", "", page.destinationId),
        isPlace = isPlace,
        ownId = page.id,
        // The server names it from the link.
        needsName = page.source.url == null,
        save = page.date?.let { "Add to ${dayText(it)}" } ?: "Save Idea",
        onSave = { id, draft, _ -> save(id, draft, page.date) },
        orElse = if (page.date == null) null else "Idea only" to { id, draft, _ -> save(id, draft, null) },
    )
}

@Composable
fun EditIdeaScreen(
    scope: TripScope,
    id: String,
) {
    val app = scope.app
    val answer by app.answer(Paths.ideas(scope.tripId), ListSerializer(Idea.serializer()), List<Idea>::with)
    val near = answer.value?.find { it.id == id }
    val now =
        if (near != null || answer.value == null) {
            near
        } else {
            val everywhere by
                app.answer(Paths.everywhere(scope.tripId), ListSerializer(Idea.serializer()), List<Idea>::with)
            everywhere.value?.find { it.id == id }
        }
    // Stays when it goes from the list meanwhile.
    var seen by remember { mutableStateOf(now) }
    if (now != null && now != seen) seen = now
    val before = seen
    if (before == null) {
        TopBar(app, "Edit Idea", scope.pages::back)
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
    IdeaForm(
        app,
        scope.pages,
        scope.trip.destinations,
        title = "Edit Idea",
        start = before.run { IdeaDraft(name, category, priority, notes, destinationId, hasOwn) },
        isPlace = before.at != null,
        canOwn = true,
        needsName = true,
        save = "Save",
        onSave = { _, draft, from ->
            // A duration that is still the shared one stays so.
            val duration = if (before.hasOwn) before.ownDurationMin else before.durationMin
            val changed = draft.changedFrom(from, duration)
            val problem =
                if (changed == IdeaFields()) {
                    null
                } else {
                    app.change(Plan.updateIdea(scope.tripId, id, changed), touches = touches).problem
                }
            if (problem == null) scope.pages.close()
            problem
        },
    ) { busy ->
        Action("Hide on this Trip", weight = Weight.TEXT, icon = R.drawable.ic_visibility_off, enabled = !busy) {
            app.hideIdea(scope.tripId, before)
            scope.pages.close()
        }
    }
}

/** What every Trip shares of an Idea. */
@Composable
fun EditSharedScreen(
    app: Travelog,
    pages: Pages,
    id: String,
) {
    val answer by app.answer(Paths.ALL_IDEAS, ListSerializer(SharedIdea.serializer()))
    val idea = answer.value?.find { it.id == id }
    if (idea == null) {
        TopBar(app, "Edit Idea", pages::back)
        if (answer.value == null && answer.pending) {
            Loading()
        } else {
            Empty("This Idea isn't here", answer.problem ?: "It may have been deleted.")
        }
        return
    }
    IdeaForm(
        app,
        pages,
        destinations = emptyList(),
        title = "Edit Idea",
        start = idea.run { IdeaDraft(name, category, "want", notes, null) },
        isPlace = true,
        shared = true,
        needsName = true,
        save = "Save",
        onSave = { _, draft, from ->
            val changed = draft.changedFrom(from)
            val problem = if (changed == IdeaFields()) null else app.changeShared(Plan.updateShared(id, changed))
            if (problem == null) pages.close()
            problem
        },
    )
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
        TopBar(app, "New Idea", scope.pages::back)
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
        app,
        scope.pages,
        scope.trip.destinations,
        title = "New Idea",
        start =
            IdeaDraft(
                (from.title ?: from.text ?: from.url)
                    .orEmpty()
                    .lineSequence()
                    .first()
                    .take(NAME_MAX),
                "activity",
                "want",
                from.text.orEmpty(),
                from.destinationHintId,
            ),
        isPlace = false,
        needsName = true,
        save = "Make it an Idea",
        onSave = { id, draft, _ ->
            val fields =
                draft.run { IdeaFields(name, category, priority, notes, KeptWith(destinationId)) }
            val request = Plan.convertInbox(scope.tripId, itemId, id, fields)
            val touches = listOf(path, Paths.ideas(scope.tripId))
            val problem = app.keepIdea(scope.tripId, id, request, fields, touches).problem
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
            scope.pages.busy = true
            coroutines.launch {
                val problem = app.change(Plan.deleteInbox(scope.tripId, itemId), touches = listOf(path)).problem
                scope.pages.busy = false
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

/** Gets an id for a new Idea, what it is now and what the form started from; says what went wrong. */
private typealias SaveIdea = suspend (id: String, IdeaDraft, from: IdeaDraft) -> String?

/** The fields of an Idea. What was typed stays when saving fails. */
@Composable
private fun IdeaForm(
    app: Travelog,
    pages: Pages,
    /** What an Idea without a place can be kept with. */
    destinations: List<Destination>,
    title: String,
    start: IdeaDraft,
    isPlace: Boolean,
    needsName: Boolean,
    save: String,
    onSave: SaveIdea,
    /** The id of a new Idea that has one already. */
    ownId: String? = null,
    /** In All Ideas: nothing that a Trip says for itself, like the priority. */
    shared: Boolean = false,
    /** Whether the Trip may have notes of its own. */
    canOwn: Boolean = false,
    orElse: Pair<String, SaveIdea>? = null,
    more: (@Composable RowScope.(busy: Boolean) -> Unit)? = null,
) {
    var name by rememberSaveable { mutableStateOf(start.name) }
    var category by rememberSaveable { mutableStateOf(start.category) }
    var priority by rememberSaveable { mutableStateOf(start.priority) }
    var notes by rememberSaveable { mutableStateOf(start.notes) }
    var destinationId by rememberSaveable { mutableStateOf(start.destinationId) }
    var own by rememberSaveable { mutableStateOf(start.own) }
    val draft = IdeaDraft(name.trim(), category, priority, notes.trim(), destinationId, own)
    // As text, so that it is kept together with what was typed.
    var startedFrom by rememberSaveable { mutableStateOf(json.encodeToString(start)) }
    val from = remember(startedFrom) { json.decodeFromString<IdeaDraft>(startedFrom) }
    // Something newer came from the server: fields that weren't touched follow it.
    LaunchedEffect(start) {
        if (start == from) return@LaunchedEffect
        if (name == from.name) name = start.name
        if (category == from.category) category = start.category
        if (priority == from.priority) priority = start.priority
        if (notes == from.notes) notes = start.notes
        if (destinationId == from.destinationId) destinationId = start.destinationId
        if (own == from.own) own = start.own
        startedFrom = json.encodeToString(start)
    }
    Unsaved(pages, name != from.name || notes != from.notes)
    // Trying again after a lost answer doesn't make a second one.
    val id = rememberSaveable { ownId ?: newKey() }
    var picking by rememberSaveable { mutableStateOf<String?>(null) }
    val busy = pages.busy
    var problem by rememberSaveable { mutableStateOf<String?>(null) }
    val coroutines = rememberCoroutineScope()

    fun submit(how: SaveIdea) {
        if (needsName && draft.name.isEmpty()) {
            problem = "Give the Idea a name."
            return
        }
        problem = null
        pages.busy = true
        coroutines.launch {
            try {
                problem = how(id, draft, from)
            } finally {
                pages.busy = false
            }
        }
    }
    Column(Modifier.fillMaxSize()) {
        TopBar(app, title, pages::back)
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).navigationBarsPadding()) {
            TextField(
                name,
                { name = it.take(NAME_MAX) },
                Modifier.fillMaxWidth().padding(horizontal = Side, vertical = 8.dp),
                enabled = !busy,
                label = { Text(if (needsName) "Name" else "Name (else as in the link)") },
                singleLine = true,
                keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
            )
            Field("Category", categoryNames[category] ?: "What the place is") { if (!busy) picking = "category" }
            if (!isPlace) {
                val destination = destinations.find { it.id == destinationId }
                Field("Keep with", destination?.name ?: "No Destination") { if (!busy) picking = "destination" }
            }
            if (!shared) {
                Quiet("Priority", Modifier.padding(Side, 12.dp, Side, 4.dp))
                Row(Modifier.padding(horizontal = Side), Arrangement.spacedBy(8.dp)) {
                    for ((value, label) in priorityNames) {
                        Option(label, value == priority) { if (!busy) priority = value }
                    }
                }
            }
            // Back to what all Trips share, which isn't at hand here.
            val dropsOwn = from.own && !own
            if (!dropsOwn) {
                TextField(
                    notes,
                    { notes = it },
                    Modifier.fillMaxWidth().padding(horizontal = Side, vertical = 16.dp),
                    enabled = !busy,
                    label = { Text("Notes") },
                    minLines = 3,
                    keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
                )
            }
            if (canOwn) {
                ListRow(
                    "Notes and duration only for this Trip",
                    Modifier.toggleable(own, enabled = !busy, role = Role.Checkbox) { own = it },
                    meta =
                        when {
                            own -> "Other Trips keep the shared ones."
                            dropsOwn -> "Saving goes back to the shared ones."
                            else -> "What you change here shows on every Trip."
                        },
                    trailing = { Checkbox(own, null, Modifier.padding(12.dp)) },
                )
            }
            Column(Modifier.padding(horizontal = Side, vertical = 8.dp), Arrangement.spacedBy(8.dp)) {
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
                    destinations.associate { it.id to it.name }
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
    PickList(title, names, selected) {
        onPick(it)
        onClose()
    }
}

/** The values to pick from, inside a sheet. */
@Composable
fun PickList(
    title: String,
    names: Map<out String?, String>,
    selected: String?,
    onPick: (String?) -> Unit,
) {
    Heading(title, Modifier.padding(horizontal = Side).padding(bottom = 8.dp))
    for ((value, name) in names) {
        ListRow(
            name,
            Modifier.selectable(value == selected, role = Role.RadioButton) { onPick(value) },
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

/** One of a few, all in sight; the chosen one is filled. */
@Composable
fun Option(
    label: String,
    selected: Boolean,
    onClick: () -> Unit,
) {
    Box(
        Modifier
            .heightIn(min = 48.dp)
            .clip(RoundedCornerShape(4.dp))
            .background(if (selected) palette.ink else palette.panel)
            .selectable(selected, role = Role.RadioButton, onClick = onClick)
            .padding(horizontal = 14.dp, vertical = 10.dp),
        Alignment.Center,
    ) {
        Text(
            label,
            style = Type.body,
            color = if (selected) palette.ground else palette.ink,
        )
    }
}

/** Asks before something is deleted that has no Undo. [delete] says what went wrong. */
@Composable
fun ConfirmDelete(
    title: String,
    text: String,
    onClose: () -> Unit,
    label: String = "Delete",
    delete: suspend () -> String?,
) {
    var busy by remember { mutableStateOf(false) }
    var problem by remember { mutableStateOf<String?>(null) }
    val coroutines = rememberCoroutineScope()
    AlertDialog(
        onDismissRequest = { if (!busy) onClose() },
        confirmButton = {
            Action(if (busy) "Deleting…" else label, weight = Weight.DANGER, enabled = !busy) {
                busy = true
                coroutines.launch {
                    problem = delete()
                    busy = false
                    if (problem == null) onClose()
                }
            }
        },
        dismissButton = { Action("Cancel", weight = Weight.TEXT, enabled = !busy, onClick = onClose) },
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
