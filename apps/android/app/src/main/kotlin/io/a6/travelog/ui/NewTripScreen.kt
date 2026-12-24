package io.a6.travelog.ui

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.DatePickerDefaults
import androidx.compose.material3.DatePickerDialog
import androidx.compose.material3.DateRangePicker
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Text
import androidx.compose.material3.TextField
import androidx.compose.material3.rememberDateRangePickerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.unit.dp
import io.a6.travelog.R
import io.a6.travelog.data.NewTrip
import io.a6.travelog.data.Travelog
import io.a6.travelog.rules.dayText
import io.a6.travelog.rules.plural
import kotlinx.coroutines.launch
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneOffset
import java.time.temporal.ChronoUnit

/** A Trip's name and dates. It needs a connection; its Stops are planned on the web. */
@Composable
fun NewTripScreen(
    app: Travelog,
    onClose: () -> Unit,
) {
    var name by rememberSaveable { mutableStateOf("") }
    var start by rememberSaveable { mutableStateOf<String?>(null) }
    var end by rememberSaveable { mutableStateOf<String?>(null) }
    // The same Trip keeps its id, so trying again after a lost answer doesn't make a second one.
    val id = rememberSaveable(name.trim(), start, end) { newKey() }
    var picking by rememberSaveable { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var problem by rememberSaveable { mutableStateOf<String?>(null) }
    val coroutines = rememberCoroutineScope()

    fun create() {
        val from = start
        val to = end
        if (name.isBlank() || from == null || to == null) {
            problem = if (name.isBlank()) "Give the Trip a name." else "Pick the days you leave and are back home."
            return
        }
        problem = null
        busy = true
        coroutines.launch {
            // Opens the Trip, and with it leaves this screen, when it worked.
            problem = app.createTrip(NewTrip(id, name.trim(), from, to))
            busy = false
        }
    }
    BackHandler(onBack = onClose)
    TopBar(app, "New Trip", onClose)
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).navigationBarsPadding()) {
        TextField(
            name,
            {
                name = it
                problem = null
            },
            Modifier.fillMaxWidth().padding(horizontal = Side, vertical = 12.dp),
            enabled = !busy,
            label = { Text("Name") },
            singleLine = true,
            keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
        )
        val from = start
        val to = end
        ListRow(
            if (from == null || to == null) "Dates" else "${dayText(from)} → ${dayText(to)}",
            meta =
                if (from == null || to == null) {
                    "Pick the days you leave and are back home"
                } else {
                    val days = ChronoUnit.DAYS.between(LocalDate.parse(from), LocalDate.parse(to)).toInt() + 1
                    "${to.take(4)} · ${plural(days, "day")}"
                },
            trailing = { Symbol(R.drawable.ic_chevron_right, Modifier.padding(12.dp), tint = palette.muted) },
            onClick = { if (!busy) picking = true },
        )
        Column(Modifier.padding(Side), Arrangement.spacedBy(16.dp)) {
            Quiet("Home is the same as for all your Trips. You can change it on the web.")
            problem?.let { Problem(it) }
            Action(
                if (busy) "Creating…" else "Create Trip",
                Modifier.fillMaxWidth(),
                Weight.PRIMARY,
                enabled = !busy,
                onClick = ::create,
            )
        }
    }
    if (picking) {
        TripDates(start, end, onClose = { picking = false }) { from, to ->
            start = from
            end = to
            problem = null
            picking = false
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun TripDates(
    start: String?,
    end: String?,
    onClose: () -> Unit,
    onPick: (String, String) -> Unit,
) {
    val state = rememberDateRangePickerState(start?.let(::millisOf), end?.let(::millisOf))
    val from = state.selectedStartDateMillis?.let(::dateOf)
    val to = state.selectedEndDateMillis?.let(::dateOf)
    // On the ground, or the days in between don't stand out.
    val colors = DatePickerDefaults.colors(containerColor = palette.ground)
    DatePickerDialog(
        onDismissRequest = onClose,
        confirmButton = {
            Action("Done", weight = Weight.TEXT, enabled = from != null && to != null) {
                if (from != null && to != null) onPick(from, to)
            }
        },
        dismissButton = { Action("Cancel", weight = Weight.TEXT, onClick = onClose) },
        colors = colors,
    ) {
        DateRangePicker(
            state,
            Modifier.weight(1f),
            title = { Quiet("Leave home and back home", Modifier.padding(start = 24.dp, top = 16.dp)) },
            headline = {
                Row(Modifier.padding(start = 24.dp, bottom = 12.dp)) {
                    Heading("${from?.let(::dayText) ?: "Leave"} → ${to?.let(::dayText) ?: "back"}")
                }
            },
            showModeToggle = false,
            colors = colors,
        )
    }
}

// The picker counts in milliseconds at midnight UTC.
private fun millisOf(date: String) =
    LocalDate
        .parse(date)
        .atStartOfDay(ZoneOffset.UTC)
        .toInstant()
        .toEpochMilli()

private fun dateOf(millis: Long) =
    Instant
        .ofEpochMilli(millis)
        .atZone(ZoneOffset.UTC)
        .toLocalDate()
        .toString()
