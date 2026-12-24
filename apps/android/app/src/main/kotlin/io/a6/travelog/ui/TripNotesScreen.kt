package io.a6.travelog.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.material3.TextField
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.unit.dp
import io.a6.travelog.data.Paths

/** Changes the Trip notes. They need a connection; what was typed stays until it is saved. */
@Composable
fun TripNotesScreen(scope: TripScope) {
    val app = scope.app
    val pages = scope.pages
    val now = scope.trip.trip.notes
    // What the text started from, to notice when somebody else has changed it meanwhile.
    var before by rememberSaveable { mutableStateOf(now) }
    var text by rememberSaveable { mutableStateOf(before) }
    var problem by rememberSaveable { mutableStateOf<String?>(null) }

    // The other version, when somebody has: to see what would be replaced.
    var theirs by rememberSaveable { mutableStateOf<String?>(null) }
    LaunchedEffect(scope.tripId) { app.fetch(Paths.trip(scope.tripId)) }
    // As long as nothing was typed it follows what is newer.
    LaunchedEffect(now) {
        if (text != before || pages.busy) return@LaunchedEffect
        before = now
        text = now
    }
    Unsaved(pages, text != before)

    fun save() {
        problem = null
        pages.busy = true
        app.finish {
            val saved = app.saveTripNotes(scope.tripId, before, text)
            pages.busy = false
            saved.newer?.let { before = it }
            theirs = saved.newer
            problem = saved.problem
            if (saved.problem == null) pages.close()
        }
    }
    Column(Modifier.fillMaxSize()) {
        TopBar(app, "Trip notes", pages::back)
        Column(
            Modifier
                .fillMaxSize()
                .navigationBarsPadding()
                .imePadding()
                .padding(Side),
            Arrangement.spacedBy(12.dp),
        ) {
            TextField(
                text,
                {
                    text = it.take(NOTES_MAX)
                    problem = cutText(it, NOTES_MAX)
                },
                Modifier.fillMaxWidth().weight(1f),
                enabled = !pages.busy,
                label = { Text("Notes") },
                supportingText = { Quiet("## for a heading, - for a list, **bold**") },
                keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
            )
            problem?.let { Problem(it) }
            theirs?.let { other ->
                Column(Modifier.heightIn(max = 160.dp).verticalScroll(rememberScrollState())) {
                    if (other.isBlank()) Quiet("They are empty now.") else SelectionContainer { Notes(other) }
                }
                Action("Add these below mine", Modifier.fillMaxWidth(), enabled = !pages.busy && other.isNotBlank()) {
                    val both = "${text.trimEnd()}\n\n$other"
                    text = both.take(NOTES_MAX)
                    problem = cutText(both, NOTES_MAX)
                    theirs = null
                }
            }
            Action(
                if (pages.busy) "Saving…" else "Replace them with mine".takeIf { theirs != null } ?: "Save",
                Modifier.fillMaxWidth(),
                Weight.PRIMARY,
                enabled = !pages.busy,
                onClick = ::save,
            )
        }
    }
}

/** What the server takes. */
private const val NOTES_MAX = 20_000
