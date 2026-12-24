package io.a6.travelog.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Text
import androidx.compose.material3.TextField
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.unit.dp

/** Changes the Trip notes. They need a connection; what was typed stays until it is saved. */
@Composable
fun TripNotesScreen(scope: TripScope) {
    val app = scope.app
    val pages = scope.pages
    // What the text started from, to notice when somebody else has changed it meanwhile.
    var before by rememberSaveable { mutableStateOf(scope.trip.trip.notes) }
    var text by rememberSaveable { mutableStateOf(before) }
    var problem by rememberSaveable { mutableStateOf<String?>(null) }

    fun save() {
        problem = null
        pages.busy = true
        app.finish {
            val saved = app.saveTripNotes(scope.tripId, before, text)
            pages.busy = false
            saved.newer?.let { before = it }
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
                    problem = null
                },
                Modifier.fillMaxWidth().weight(1f),
                enabled = !pages.busy,
                label = { Text("Notes") },
                supportingText = { Quiet("## for a heading, - for a list, **bold**") },
                keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
            )
            problem?.let { Problem(it) }
            Action(
                if (pages.busy) "Saving…" else "Save",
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
