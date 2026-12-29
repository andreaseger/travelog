package io.a6.travelog.ui

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.DashPathEffect
import android.graphics.Paint
import android.graphics.PointF
import android.graphics.RectF
import android.graphics.Typeface
import android.util.Log
import android.view.View
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.graphics.createBitmap
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import io.a6.travelog.R
import io.a6.travelog.data.MapLayers
import io.a6.travelog.rules.LatLng
import io.a6.travelog.rules.MapArea
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import org.maplibre.android.MapLibre
import org.maplibre.android.camera.CameraPosition
import org.maplibre.android.camera.CameraUpdate
import org.maplibre.android.camera.CameraUpdateFactory
import org.maplibre.android.geometry.LatLngBounds
import org.maplibre.android.maps.MapLibreMap
import org.maplibre.android.maps.MapView
import org.maplibre.android.maps.Style
import org.maplibre.android.offline.OfflineManager
import org.maplibre.android.snapshotter.MapSnapshot
import org.maplibre.android.snapshotter.MapSnapshotter
import org.maplibre.android.style.expressions.Expression
import org.maplibre.android.style.expressions.Expression.get
import org.maplibre.android.style.expressions.Expression.has
import org.maplibre.android.style.expressions.Expression.literal
import org.maplibre.android.style.expressions.Expression.not
import org.maplibre.android.style.expressions.Expression.product
import org.maplibre.android.style.layers.LineLayer
import org.maplibre.android.style.layers.PropertyFactory.iconAllowOverlap
import org.maplibre.android.style.layers.PropertyFactory.iconIgnorePlacement
import org.maplibre.android.style.layers.PropertyFactory.iconImage
import org.maplibre.android.style.layers.PropertyFactory.lineColor
import org.maplibre.android.style.layers.PropertyFactory.lineWidth
import org.maplibre.android.style.layers.PropertyFactory.symbolSortKey
import org.maplibre.android.style.layers.PropertyFactory.textAllowOverlap
import org.maplibre.android.style.layers.PropertyFactory.textAnchor
import org.maplibre.android.style.layers.PropertyFactory.textColor
import org.maplibre.android.style.layers.PropertyFactory.textField
import org.maplibre.android.style.layers.PropertyFactory.textFont
import org.maplibre.android.style.layers.PropertyFactory.textHaloColor
import org.maplibre.android.style.layers.PropertyFactory.textHaloWidth
import org.maplibre.android.style.layers.PropertyFactory.textIgnorePlacement
import org.maplibre.android.style.layers.PropertyFactory.textMaxWidth
import org.maplibre.android.style.layers.PropertyFactory.textOffset
import org.maplibre.android.style.layers.PropertyFactory.textSize
import org.maplibre.android.style.layers.SymbolLayer
import org.maplibre.android.style.sources.GeoJsonOptions
import org.maplibre.android.style.sources.GeoJsonSource
import org.maplibre.geojson.Feature
import org.maplibre.geojson.FeatureCollection
import org.maplibre.geojson.LineString
import org.maplibre.geojson.Point
import kotlin.coroutines.resume
import kotlin.math.roundToInt
import org.maplibre.android.geometry.LatLng as MapLatLng

/** How a marker is drawn; later ones lie on top. */
enum class Pin { SUGGESTION, VISITED, DONE, IDEA, PLANNED, STAY, OPEN_STAY, NEXT, YOU }

data class Marker(
    val id: String,
    val at: LatLng,
    val pin: Pin,
    val name: String = "",
    /** On a Visit, its place in the day. */
    val number: Int? = null,
)

/**
 * The map: OpenStreetMap drawn by MapLibre, in the web's style (ADR 0005, 0009). This file is all that
 * knows MapLibre; another map would be another version of this function and of [mapPicture].
 *
 * It shows all of [fit] whenever [fitKey] changes, and otherwise stays where you moved it: [onMoved] says to
 * where, and with [start] it is there again when you come back.
 */
@Composable
fun TripMap(
    /** Null while it isn't known yet: the map waits for it. */
    ground: MapGround?,
    markers: List<Marker>,
    path: List<LatLng>,
    selected: String?,
    fit: List<LatLng>,
    fitKey: Any?,
    onSelect: (String?) -> Unit,
    modifier: Modifier = Modifier,
    /** Whether markers close together are one with their number, which a tap opens. */
    group: Boolean = false,
    start: MapArea? = null,
    onMoved: ((MapArea) -> Unit)? = null,
) {
    val context = LocalContext.current
    val p = ground?.palette ?: palette
    val density = LocalDensity.current.density
    val view =
        remember {
            startMaps(context)
            MapView(context).apply { importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS }
        }
    var map by remember { mutableStateOf<MapLibreMap?>(null) }
    var style by remember { mutableStateOf<Style?>(null) }
    val select by rememberUpdatedState(onSelect)
    val moved by rememberUpdatedState(onMoved)
    var byHand by remember { mutableStateOf(false) }
    val (startArea, startKey) = remember { start to fitKey }
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    DisposableEffect(lifecycle, view) {
        view.onCreate(null)
        // Brings the view to where the screen is: added now, the observer gets every step up to here.
        val observer =
            LifecycleEventObserver { _, event ->
                when (event) {
                    Lifecycle.Event.ON_START -> view.onStart()
                    Lifecycle.Event.ON_RESUME -> view.onResume()
                    Lifecycle.Event.ON_PAUSE -> view.onPause()
                    Lifecycle.Event.ON_STOP -> view.onStop()
                    else -> Unit
                }
            }
        lifecycle.addObserver(observer)
        view.getMapAsync { ready ->
            ready.uiSettings.apply {
                // The credit is always there in words, below.
                isLogoEnabled = false
                isAttributionEnabled = false
                isRotateGesturesEnabled = false
                isTiltGesturesEnabled = false
                isCompassEnabled = false
            }
            ready.addOnMapClickListener { at ->
                val point = ready.projection.toScreenLocation(at)
                val marker = ready.markerAt(point, 16 * density)
                val into = if (marker == null) ready.groupAt(point, 16 * density) else null
                if (into == null) {
                    select(marker)
                } else {
                    byHand = true
                    ready.animateCamera(into)
                }
                true
            }
            ready.addOnCameraMoveStartedListener { why ->
                if (why == MapLibreMap.OnCameraMoveStartedListener.REASON_API_GESTURE) byHand = true
            }
            ready.addOnCameraIdleListener {
                if (byHand) moved?.invoke(ready.projection.visibleRegion.latLngBounds.area)
            }
            map = ready
        }
        onDispose {
            lifecycle.removeObserver(observer)
            if (lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED)) view.onPause()
            if (lifecycle.currentState.isAtLeast(Lifecycle.State.STARTED)) view.onStop()
            view.onDestroy()
        }
    }
    LaunchedEffect(map, ground) {
        val ready = map ?: return@LaunchedEffect
        if (ground == null) return@LaunchedEffect
        // A city's lines are worth a few frames.
        val drawn = withContext(Dispatchers.Default) { ground.style(context) }
        style = null
        ready.setStyle(Style.Builder().fromJson(drawn)) { style = it.apply { addTrip(ground.palette, group, density) } }
    }
    LaunchedEffect(style, markers, path, selected) {
        val current = style?.takeIf { it.isFullyLoaded || it.getSource(MARKERS) != null } ?: return@LaunchedEffect
        val features =
            markers.sortedBy { it.pin }.map { marker ->
                val image = "${marker.pin}:${marker.number ?: ""}:${marker.id == selected}"
                if (current.getImage(image) == null) {
                    current.addImage(image, drawPin(marker.pin, marker.number, marker.id == selected, p, density))
                }
                Feature.fromGeometry(marker.at.point).apply {
                    addStringProperty(ID, marker.id)
                    addStringProperty(IMAGE, image)
                    addStringProperty(NAME, if (marker.pin in QUIET_PINS && marker.id != selected) "" else marker.name)
                    addNumberProperty(ORDER, if (marker.id == selected) 100 else marker.pin.ordinal)
                }
            }
        current.getSourceAs<GeoJsonSource>(MARKERS)?.setGeoJson(FeatureCollection.fromFeatures(features))
        current.getSourceAs<GeoJsonSource>(PATH)?.setGeoJson(LineString.fromLngLats(path.map { it.point }))
    }
    LaunchedEffect(map, fitKey, fit.isEmpty()) {
        // The sheet may have made room in the same step: once the map has its size.
        withFrameNanos {}
        if (startArea != null && fitKey == startKey) {
            map?.moveCamera(CameraUpdateFactory.newLatLngBounds(startArea.bounds, 0))
        } else {
            byHand = false
            map?.show(fit, (48 * density).roundToInt())
        }
    }
    Box(modifier) {
        AndroidView({ view }, Modifier.fillMaxSize().semantics { contentDescription = "Map" })
        Text(
            stringResource((ground?.layers ?: MapLayers()).credit),
            Modifier.align(Alignment.BottomStart).navigationBarsPadding().padding(4.dp),
            palette.muted,
            fontSize = 11.sp,
            lineHeight = 14.sp,
        )
    }
}

/** MapLibre with room for the heights of Outdoors, which would push a city's own tiles out of its usual 50 MB. */
private fun startMaps(context: Context) {
    MapLibre.getInstance(context)
    OfflineManager.getInstance(context).setMaximumAmbientCacheSize(MAP_CACHE_BYTES, null)
}

private const val MAP_CACHE_BYTES = 200L * 1024 * 1024

/**
 * The same map as a still picture, for a widget. Null when it can't be drawn, such as offline in a place that
 * was never on the map.
 */
suspend fun mapPicture(
    context: Context,
    markers: List<Marker>,
    path: List<LatLng>,
    ground: MapGround,
    width: Int,
    height: Int,
): Bitmap? =
    withContext(Dispatchers.Main) {
        val p = ground.palette
        val places = markers.map { MapLatLng(it.at.lat, it.at.lng) }.distinct()
        if (places.isEmpty()) return@withContext null
        startMaps(context)
        val style = withContext(Dispatchers.Default) { ground.withoutHills().style(context) }
        val density = context.resources.displayMetrics.density
        val options =
            MapSnapshotter
                .Options((width / density).roundToInt(), (height / density).roundToInt())
                .withPixelRatio(density)
                .withStyleBuilder(Style.Builder().fromJson(style))
                .withLogo(false)
                .withAttribution(false)
        if (places.size == 1) {
            options.withCameraPosition(
                CameraPosition
                    .Builder()
                    .target(places[0])
                    .zoom(13.0)
                    .build(),
            )
        } else {
            val edge = (36 * density).roundToInt()
            options.withRegion(LatLngBounds.Builder().includes(places).build()).withPadding(edge, edge, edge, edge)
        }
        val snapshot =
            // Offline it would wait for a connection.
            withTimeoutOrNull(PICTURE_MS) {
                suspendCancellableCoroutine<MapSnapshot?> { waiting ->
                    val snapshotter = MapSnapshotter(context, options)
                    waiting.invokeOnCancellation { snapshotter.cancel() }
                    snapshotter.start({ waiting.resume(it) }) { problem ->
                        Log.i("Travelog", "No map picture: $problem")
                        waiting.resume(null)
                    }
                }
            } ?: return@withContext null

        fun spot(at: LatLng) = snapshot.pixelForLatLng(MapLatLng(at.lat, at.lng))
        val picture = snapshot.bitmap.copy(Bitmap.Config.ARGB_8888, true)
        val canvas = Canvas(picture)
        val paint = Paint(Paint.ANTI_ALIAS_FLAG)
        paint.color = p.ink.toArgb()
        paint.strokeWidth = 1.5f * density
        for ((a, b) in path.map(::spot).zipWithNext()) canvas.drawLine(a.x, a.y, b.x, b.y, paint)
        for (marker in markers.sortedBy { it.pin }) {
            val pin = drawPin(marker.pin, marker.number, selected = false, p, density)
            val at = spot(marker.at)
            canvas.drawBitmap(pin, at.x - pin.width / 2, at.y - pin.height / 2, null)
        }
        picture
    }

private const val PICTURE_MS = 6_000L

/** Without their name on the map. */
private val QUIET_PINS = setOf(Pin.DONE, Pin.SUGGESTION)

private const val MARKERS = "trip-markers"
private const val NAMES = "trip-names"
private const val PATH = "trip-path"
private const val GROUPS = "trip-groups"
private const val COUNT = "point_count"
private const val ID = "id"
private const val IMAGE = "image"
private const val NAME = "name"
private const val ORDER = "order"

private val LatLngBounds.area get() = MapArea(latitudeSouth, longitudeWest, latitudeNorth, longitudeEast)

private val MapArea.bounds get() = LatLngBounds.from(north, east, south, west)

private val LatLng.point get() = Point.fromLngLat(lng, lat)

private fun MapLibreMap.markerAt(
    point: PointF,
    slop: Float,
): String? =
    queryRenderedFeatures(point.around(slop), MARKERS)
        .filter { it.getStringProperty(ID) != "you" }
        .maxByOrNull { it.getNumberProperty(ORDER).toInt() }
        ?.getStringProperty(ID)

private fun PointF.around(slop: Float) = RectF(x - slop, y - slop, x + slop, y + slop)

/** Closer to the group at a point, where it comes apart. */
private fun MapLibreMap.groupAt(
    point: PointF,
    slop: Float,
): CameraUpdate? {
    val group = queryRenderedFeatures(point.around(slop), GROUPS).firstOrNull() ?: return null
    val at = group.geometry() as? Point ?: return null
    val zoom = style?.getSourceAs<GeoJsonSource>(MARKERS)?.getClusterExpansionZoom(group) ?: return null
    return CameraUpdateFactory.newLatLngZoom(MapLatLng(at.latitude(), at.longitude()), zoom.toDouble())
}

private fun MapLibreMap.show(
    places: List<LatLng>,
    padding: Int,
) {
    val points = places.map { MapLatLng(it.lat, it.lng) }.distinct()
    when {
        points.size == 1 -> {
            moveCamera(CameraUpdateFactory.newLatLngZoom(points[0], 13.0))
        }

        points.size > 1 -> {
            moveCamera(CameraUpdateFactory.newLatLngBounds(LatLngBounds.Builder().includes(points).build(), padding))
            if (cameraPosition.zoom > 15) moveCamera(CameraUpdateFactory.zoomTo(15.0))
        }
    }
}

private fun Style.addTrip(
    p: Palette,
    group: Boolean,
    density: Float,
) {
    addSource(GeoJsonSource(PATH))
    val options = GeoJsonOptions().withCluster(group).withClusterRadius(32).withClusterMaxZoom(14)
    addSource(GeoJsonSource(MARKERS, options))
    addLayer(LineLayer(PATH, PATH).withProperties(lineColor(p.ink.toArgb()), lineWidth(1.5f)))
    addLayer(
        SymbolLayer(MARKERS, MARKERS)
            .withProperties(
                iconImage(get(IMAGE)),
                iconAllowOverlap(true),
                iconIgnorePlacement(true),
                symbolSortKey(get(ORDER)),
            ).withFilter(not(has(COUNT))),
    )
    if (group) {
        addImage(GROUPS, drawGroup(p, density))
        addLayer(
            SymbolLayer(GROUPS, MARKERS)
                .withProperties(
                    iconImage(GROUPS),
                    iconAllowOverlap(true),
                    iconIgnorePlacement(true),
                    textField(Expression.toString(get(COUNT))),
                    textFont(arrayOf("Noto Sans Regular")),
                    textSize(13f),
                    textColor(p.ink.toArgb()),
                    textAllowOverlap(true),
                    textIgnorePlacement(true),
                ).withFilter(has(COUNT)),
        )
    }
    // Of their own: the last marker drawn lies on top, but the first name placed gets the room.
    addLayer(
        SymbolLayer(NAMES, MARKERS).withProperties(
            textField(get(NAME)),
            symbolSortKey(product(get(ORDER), literal(-1))),
            textFont(arrayOf("Noto Sans Regular")),
            textSize(13f),
            textAnchor("top"),
            textOffset(arrayOf(0f, 1.3f)),
            textMaxWidth(9f),
            textColor(p.ink.toArgb()),
            textHaloColor(p.ground.toArgb()),
            textHaloWidth(1.5f),
        ),
    )
}

/** Several Ideas close together: dashed as one is, and round. Their number goes on top. */
private fun drawGroup(
    p: Palette,
    density: Float,
): Bitmap {
    val side = (34 * density).roundToInt()
    val bitmap = createBitmap(side, side)
    val canvas = Canvas(bitmap)
    canvas.scale(density, density)
    val paint = Paint(Paint.ANTI_ALIAS_FLAG)
    paint.color = p.ground.toArgb()
    canvas.drawCircle(17f, 17f, 16f, paint)
    paint.color = p.ink.toArgb()
    paint.style = Paint.Style.STROKE
    paint.strokeWidth = 1.5f
    paint.pathEffect = DashPathEffect(floatArrayOf(3f, 2.5f), 0f)
    canvas.drawCircle(17f, 17f, 15f, paint)
    return bitmap
}

/** The markers of the design language: ink on a day, dashed without one, blue next, round for the Stay (an outline until it is booked). */
private fun drawPin(
    pin: Pin,
    number: Int?,
    selected: Boolean,
    p: Palette,
    density: Float,
): Bitmap {
    val stay = pin == Pin.STAY || pin == Pin.OPEN_STAY
    val side = if (stay || pin == Pin.NEXT || selected) 34f else 26f
    val box = side + 8
    val bitmap = createBitmap((box * density).roundToInt(), (box * density).roundToInt())
    val canvas = Canvas(bitmap)
    canvas.scale(density, density)
    val middle = box / 2
    val paint = Paint(Paint.ANTI_ALIAS_FLAG)
    val round = stay || pin == Pin.YOU || pin == Pin.SUGGESTION

    fun shape(
        inset: Float,
        colour: Int,
        stroke: Float = 0f,
        dashed: Boolean = false,
    ) {
        paint.color = colour
        paint.style = if (stroke > 0) Paint.Style.STROKE else Paint.Style.FILL
        paint.strokeWidth = stroke
        paint.pathEffect = if (dashed) DashPathEffect(floatArrayOf(3f, 2.5f), 0f) else null
        val half = side / 2 - inset
        if (round) {
            canvas.drawCircle(middle, middle, half, paint)
        } else {
            canvas.drawRoundRect(middle - half, middle - half, middle + half, middle + half, 4f, 4f, paint)
        }
    }

    val ground = p.ground.toArgb()
    val ink = p.ink.toArgb()
    if (selected) shape(-3f, ink, 2f)
    val sign =
        when (pin) {
            Pin.YOU -> {
                shape(0f, p.now.copy(alpha = 0.2f).toArgb())
                shape(side / 2 - 8, ground)
                shape(side / 2 - 6, p.now.toArgb())
                null
            }

            // Not an Idea yet: a small dot.
            Pin.SUGGESTION -> {
                shape(side / 2 - 6, ground)
                shape(side / 2 - 4.5f, (if (selected) p.ink else p.past).toArgb())
                null
            }

            Pin.IDEA -> {
                shape(0f, ground)
                shape(0.75f, ink, 1.5f, dashed = true)
                ink
            }

            // On an earlier Trip.
            Pin.VISITED -> {
                shape(0f, ground)
                shape(0.75f, p.past.toArgb(), 1.5f, dashed = true)
                p.muted.toArgb()
            }

            Pin.OPEN_STAY -> {
                shape(0f, ground)
                shape(1f, ink, 2f)
                ink
            }

            else -> {
                shape(-1.5f, ground)
                shape(
                    0f,
                    when (pin) {
                        Pin.DONE -> p.past.toArgb()
                        Pin.NEXT -> p.now.toArgb()
                        else -> ink
                    },
                )
                ground
            }
        } ?: return bitmap
    paint.style = Paint.Style.FILL
    paint.pathEffect = null
    paint.color = sign
    val text = number?.toString() ?: if (pin == Pin.DONE) "✓" else ""
    if (stay) {
        // A bed: its head, its mattress and two feet.
        canvas.drawRect(middle - 9, middle - 6, middle - 7, middle + 6, paint)
        canvas.drawRect(middle - 9, middle + 1, middle + 9, middle + 4, paint)
        canvas.drawRect(middle + 7, middle + 1, middle + 9, middle + 6, paint)
        canvas.drawRect(middle - 1, middle - 4, middle + 9, middle, paint)
        canvas.drawCircle(middle - 4, middle - 2, 2f, paint)
    } else if (text.isNotEmpty()) {
        paint.textAlign = Paint.Align.CENTER
        paint.textSize = 14f
        paint.typeface = Typeface.DEFAULT_BOLD
        canvas.drawText(text, middle, middle - (paint.ascent() + paint.descent()) / 2, paint)
    } else {
        canvas.drawCircle(middle, middle, 3f, paint)
    }
    return bitmap
}
