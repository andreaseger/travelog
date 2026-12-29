package io.a6.travelog.ui

import android.content.Context
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.selection.toggleable
import androidx.compose.material3.Checkbox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import io.a6.travelog.R
import io.a6.travelog.data.FoundLines
import io.a6.travelog.data.HighSpeedRail
import io.a6.travelog.data.MapLayers
import io.a6.travelog.data.MapStyle
import io.a6.travelog.data.Paths
import io.a6.travelog.data.TransitLine
import io.a6.travelog.data.Travelog
import io.a6.travelog.data.json
import io.a6.travelog.rules.transitGeoJson
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import java.util.Locale

/** What a map shows below the trip: the layers picked on this phone, and the lines of the city it is about. */
data class MapGround(
    val palette: Palette,
    val layers: MapLayers = MapLayers(),
    val lines: List<TransitLine> = emptyList(),
    private val hills: Boolean = true,
) {
    /** For a still picture, which isn't drawn at all when one of its sources can't be had. */
    fun withoutHills() = copy(hills = false)

    /** The web's style for it, with the lines in it. */
    fun style(context: Context): String {
        val file =
            listOfNotNull(
                if (palette.dark) "map-dark" else "map-light",
                layers.style.key.takeIf { layers.style != MapStyle.QUIET },
                if (!layers.transport) {
                    null
                } else if (lines.isEmpty()) {
                    "railways"
                } else {
                    "lines"
                },
            ).joinToString("-", postfix = ".json")
        val style =
            context.assets
                .open(file)
                .reader()
                .use { it.readText() }
                .let { if (hills) it else flat(it) }
                .replace(HighSpeedRail.SHIPPED, HighSpeedRail.source(context))
        if (!layers.transport || lines.isEmpty()) return style
        val drawn = transitGeoJson(lines, palette.land.hex, palette.ink.hex, palette.muted.hex)
        return style.replace("\"%LINES%\"", "$drawn")
    }

    private fun flat(style: String): String {
        val all = json.parseToJsonElement(style).jsonObject
        val layers =
            all.getValue("layers").jsonArray.filter { it.jsonObject["source"]?.jsonPrimitive?.content != HILLS }
        return JsonObject(
            all + ("sources" to JsonObject(all.getValue("sources").jsonObject - HILLS)) +
                ("layers" to JsonArray(layers)),
        ).toString()
    }

    private companion object {
        const val HILLS = "hills"
    }
}

/** Whom the map is from. */
val MapLayers.credit get() = if (style == MapStyle.OUTDOORS) R.string.map_credit_hills else R.string.map_credit

val Color.hex get() = "#%06x".format(Locale.ROOT, toArgb() and 0xFFFFFF)

/** The [ground] of a map, null until it is known, and why the lines of its city aren't on it. */
class ShownLayers(
    val ground: MapGround?,
    val hint: String?,
)

/** The layers for a map about a Destination. Its lines come from their copy, or else from the server. */
@Composable
fun rememberMapLayers(
    scope: TripScope,
    destinationId: String?,
): ShownLayers {
    val app = scope.app
    val layers by app.mapLayers.collectAsStateWithLifecycle()
    val p = palette.on(layers)
    if (!layers.transport || destinationId == null) {
        return ShownLayers(remember(p, layers) { MapGround(p, layers) }, null)
    }
    return androidx.compose.runtime.key(destinationId) {
        val online by app.online.collectAsStateWithLifecycle()
        val copy = remember { app.observe(Paths.transitLines(scope.tripId, destinationId), FoundLines.serializer()) }
        // Null until the copy was looked for: a map drawn before that would be drawn twice.
        val found by copy.collectAsStateWithLifecycle(null)
        var problem by remember { mutableStateOf<String?>(null) }
        LaunchedEffect(online) {
            problem = null
            problem = app.keepLines(scope.tripId, destinationId)
        }
        val lines = found?.value?.lines
        ShownLayers(
            remember(p, layers, lines, found != null) {
                if (found == null) null else MapGround(p, layers, lines.orEmpty())
            },
            when {
                found == null || lines != null -> null
                problem != null -> "Lines aren't available right now"
                else -> "Loading the lines…"
            },
        )
    }
}

/** The map's button for what it shows besides the trip. */
@Composable
fun LayersButton(
    app: Travelog,
    hint: String?,
    modifier: Modifier = Modifier,
) {
    var open by rememberSaveable { mutableStateOf(false) }
    MapButton(R.drawable.ic_layers, "Map layers", modifier) { open = true }
    if (open) LayersSheet(app, hint) { open = false }
}

/** The choices hold for every map on this phone. */
@Composable
fun LayersSheet(
    app: Travelog,
    /** Why there are no lines. */
    hint: String? = null,
    onClose: () -> Unit,
) = Sheet(onClose) {
    val layers by app.mapLayers.collectAsStateWithLifecycle()
    Heading("Map layers", Modifier.padding(horizontal = Side).padding(bottom = 12.dp))
    FlowRow(
        Modifier.padding(horizontal = Side).selectableGroup(),
        Arrangement.spacedBy(8.dp),
        Arrangement.spacedBy(8.dp),
    ) {
        for (style in MapStyle.entries) {
            Option(style.label, layers.style == style) { app.setMapLayers(layers.copy(style = style)) }
        }
    }
    ListRow(
        "Public transport",
        Modifier.padding(top = 8.dp).toggleable(layers.transport, role = Role.Checkbox) {
            app.setMapLayers(layers.copy(transport = it))
        },
        meta = hint?.takeIf { layers.transport } ?: "Railways, subways, trams",
        trailing = { Checkbox(layers.transport, null, Modifier.padding(12.dp)) },
    )
}
