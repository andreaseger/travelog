package io.a6.travelog.ui

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.MutableState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import io.a6.travelog.data.Idea
import io.a6.travelog.data.Travelog
import io.a6.travelog.data.json
import io.a6.travelog.rules.MapArea

// The map of many Ideas, for a Trip's and for All Ideas.

/** What of the map was looked at, which the list beside it follows. */
class Seen(
    private val saved: MutableState<String?>,
    private val fits: MutableState<Int>,
) {
    /** Null until the map is moved: then it shows all of them. */
    var area: MapArea?
        get() = saved.value?.let { json.decodeFromString<MapArea>(it) }
        set(value) {
            saved.value = value?.let { json.encodeToString(it) }
        }

    /** Goes up when the map is to show all again. */
    val fit get() = fits.value

    fun showAll() {
        area = null
        fits.value++
    }
}

@Composable
fun rememberSeen(): Seen {
    // As text, so it is still there when Android has stopped the app.
    val saved = rememberSaveable { mutableStateOf<String?>(null) }
    val fits = rememberSaveable { mutableIntStateOf(0) }
    return remember(saved, fits) { Seen(saved, fits) }
}

/** Says that the list follows the map, while that leaves some out. */
@Composable
fun OnMapNote(
    shown: Int,
    all: Int,
    seen: Seen,
) {
    if (shown == all) return
    Row(Modifier.padding(start = Side, end = 8.dp), verticalAlignment = Alignment.CenterVertically) {
        Quiet("$shown of $all on this part of the map", Modifier.weight(1f))
        Action("Show all", weight = Weight.TEXT, onClick = seen::showAll)
    }
}

val Idea.visitedText get() = visited?.let { "visited on ${it.tripName}" }

/** Its marker while no day is about it. */
val Idea.pin
    get() =
        when {
            visits.any { it.status == "planned" } -> Pin.PLANNED
            visits.any { it.status == "done" } -> Pin.DONE
            visited != null -> Pin.VISITED
            else -> Pin.IDEA
        }

/** Null without a place. */
val Idea.marker get() = at?.let { Marker(id, it, pin, name) }

@Composable
fun IdeasMap(
    app: Travelog,
    markers: List<Marker?>,
    selected: String?,
    seen: Seen,
    /** Changes with what is on the map, which is then all shown again. */
    of: String,
    onSelect: (String?) -> Unit,
) {
    val layers by app.mapLayers.collectAsStateWithLifecycle()
    val p = palette.on(layers)
    val placed = remember(markers) { markers.filterNotNull() }
    Box(Modifier.fillMaxSize()) {
        TripMap(
            // The lines of a city are for the maps about one.
            ground = remember(p, layers) { MapGround(p, layers) },
            markers = placed,
            path = emptyList(),
            selected = selected,
            fit = remember(placed) { placed.map { it.at } },
            fitKey = "$of ${seen.fit}",
            onSelect = onSelect,
            modifier = Modifier.fillMaxSize(),
            group = true,
            start = seen.area,
            onMoved = { seen.area = it },
        )
        LayersButton(app, null, Modifier.align(Alignment.TopEnd).padding(12.dp))
    }
}
