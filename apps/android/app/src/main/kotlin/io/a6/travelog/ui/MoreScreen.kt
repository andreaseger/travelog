package io.a6.travelog.ui

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.core.net.toUri
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import io.a6.travelog.BuildConfig
import io.a6.travelog.R
import io.a6.travelog.data.Paths
import io.a6.travelog.data.Todos
import io.a6.travelog.data.Update
import io.a6.travelog.data.Write
import io.a6.travelog.rules.dayText
import io.a6.travelog.rules.plural
import io.a6.travelog.rules.with
import java.util.Locale

@Composable
fun MoreScreen(scope: TripScope) {
    val app = scope.app
    val context = LocalContext.current
    val answer by app.answer(Paths.todos(scope.tripId), Todos.serializer(), Todos::with)
    val writes by app.writes.collectAsStateWithLifecycle()
    val refused by app.refused.collectAsStateWithLifecycle()
    val session by app.session.collectAsStateWithLifecycle()
    val update by app.update.collectAsStateWithLifecycle()
    val unsent = writes.size + refused.size + app.unreadable
    var leaving by remember { mutableStateOf(false) }

    fun signOut() {
        leaving = false
        app.signOut()
    }
    Column(Modifier.fillMaxSize()) {
        TopBar(app, scope.trip.trip.name)
        LazyColumn(Modifier.fillMaxSize()) {
            if (writes.isNotEmpty()) {
                item("waiting") { Title("Waiting to be sent") }
                items(writes, key = { it.key }) { write ->
                    ListRow(
                        write.words,
                        leading = { Symbol(R.drawable.ic_cloud_upload, tint = palette.muted) },
                        trailing = { Action("Discard", weight = Weight.TEXT) { app.discard(write) } },
                    )
                }
            }
            if (refused.isNotEmpty() || app.unreadable > 0) {
                item("refused") {
                    Title("Not saved")
                    if (app.unreadable > 0) {
                        Quiet(
                            "${plural(app.unreadable, "change")} from another version of the app. It is kept for that one.",
                            Modifier.padding(horizontal = Side),
                        )
                    }
                }
                items(refused, key = { it.write.key }) { kept ->
                    // To copy what was typed.
                    SelectionContainer {
                        ListRow(
                            kept.write.words,
                            meta =
                                (kept.write as? Write.AddToInbox)
                                    ?.run { listOfNotNull(item.url, item.text) }
                                    ?.joinToString("\n"),
                            problem = kept.refused,
                            trailing = { Action("Discard", weight = Weight.TEXT) { app.discard(kept) } },
                        )
                    }
                }
            }
            item("todos") {
                Title("To-dos")
                val todos = answer.value
                when {
                    todos == null -> {
                        if (answer.pending) {
                            Loading()
                        } else {
                            Quiet(
                                answer.problem.orEmpty(),
                                Modifier.padding(horizontal = Side),
                            )
                        }
                    }

                    todos.manual.isEmpty() && todos.generated.isEmpty() -> {
                        Quiet(
                            "Nothing to do.",
                            Modifier.padding(horizontal = Side),
                        )
                    }
                }
            }
            answer.value?.let { todos ->
                items(todos.generated.sortedBy { it.kind != "conflict" }, key = { it.key }) { todo ->
                    if (todo.kind == "conflict") {
                        ListRow(
                            todo.title,
                            leading = { Symbol(R.drawable.ic_warning, label = "Conflict", tint = palette.problem) },
                        )
                    } else {
                        ListRow(todo.title, leading = { Symbol(R.drawable.ic_flag, tint = palette.muted) })
                    }
                }
                val manual = todos.manual.sortedWith(compareBy({ it.done }, { it.due == null }, { it.due }))
                items(manual, key = { it.id }) { todo ->
                    ListRow(
                        todo.title,
                        meta =
                            listOfNotNull(todo.due?.let { "by ${dayText(it)}" }, todo.notes.ifBlank { null })
                                .joinToString(" · "),
                        faded = todo.done,
                        trailing = {
                            DoneBox(todo.title, todo.done) {
                                app.write(Write.TickTodo(newKey(), scope.tripId, todo.id, todo.title, it))
                            }
                        },
                    )
                }
            }
            if (scope.trip.trip.notes
                    .isNotBlank()
            ) {
                item("notes") {
                    Title("Trip notes")
                    Notes(scope.trip.trip.notes, Modifier.padding(horizontal = Side))
                }
            }
            item("app") {
                Title("Travelog")
                update?.let {
                    ListRow(
                        "Version ${it.release.version} is available",
                        meta = it.words,
                        problem = it.problem,
                        trailing = { Action(it.step, enabled = it.progress == null, onClick = app::installUpdate) },
                    )
                }
                ListRow("All Trips", onClick = { app.open(null) })
                ListRow(
                    "Open on the web",
                    meta = "Stays, Legs, sharing, Documents and settings",
                    onClick = { session?.let { context.open("${it.server}/trips/${scope.tripId}/route".toUri()) } },
                )
                ListRow(
                    "Sign in by fingerprint",
                    meta = "Add a passkey in the browser, for the next time you sign in",
                    onClick = { session?.let { context.open("${it.server}/settings#account".toUri()) } },
                )
                ListRow(
                    "Sign out",
                    meta = session?.user?.email,
                    onClick = { if (unsent == 0) signOut() else leaving = true },
                )
                Quiet("Version ${BuildConfig.VERSION_NAME}", Modifier.padding(Side))
            }
        }
    }
    if (leaving) {
        AlertDialog(
            onDismissRequest = { leaving = false },
            confirmButton = { Action("Sign out", weight = Weight.TEXT, onClick = ::signOut) },
            dismissButton = { Action("Cancel", weight = Weight.TEXT) { leaving = false } },
            title = { Text("Sign out and lose changes?") },
            text = { Text("Only this phone has ${plural(unsent, "change")}. Signing out deletes what isn't sent.") },
            containerColor = palette.ground,
        )
    }
}

/** How far the update is. */
val Update.words
    get() =
        when {
            progress != null -> "Downloading, $progress %"
            apk != null -> "Downloaded"
            else -> "%.0f MB".format(Locale.ENGLISH, release.size / 1e6)
        }

/** What its button does. */
val Update.step get() = if (apk != null) "Install" else "Update"

@Composable
private fun Title(text: String) = Heading(text, Modifier.padding(Side, 24.dp, Side, 8.dp))
