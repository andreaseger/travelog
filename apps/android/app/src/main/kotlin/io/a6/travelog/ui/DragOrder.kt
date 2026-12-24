package io.a6.travelog.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectDragGesturesAfterLongPress
import androidx.compose.foundation.gestures.scrollBy
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Modifier
import androidx.compose.ui.composed
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import kotlin.math.abs

/** Where a row would go: right before or [after] the one with [key]. */
data class DropSpot(
    val key: String,
    val after: Boolean,
)

/**
 * Hold a row of a list and drag it to another place. The others stay where they are; a line shows where it goes,
 * so nothing jumps under the finger. The rows are known by their keys in the list.
 */
class DragOrder(
    val list: LazyListState,
) {
    /** The key of the row on the way. */
    var dragged by mutableStateOf<String?>(null)
        private set
    var spot by mutableStateOf<DropSpot?>(null)
        private set

    /** Of the finger, from the top of the list, and where it took the row. */
    var finger by mutableFloatStateOf(0f)
        private set
    private var start = 0f

    /** Holding a row still near the edge isn't meant to scroll. */
    private var hasMoved by mutableStateOf(false)

    /** How near the top or bottom the list scrolls, and how far the finger has to go before, in pixels. */
    internal var edge = 0f
    internal var slop = 0f

    internal var isRow: (String) -> Boolean = { false }
    internal var canDrop: (String, DropSpot) -> Boolean = { _, _ -> false }

    private val rows get() = list.layoutInfo.visibleItemsInfo

    private fun rowAt(y: Float) = rows.firstOrNull { y >= it.offset && y < it.offset + it.size }

    /** Whether there is a row to drag at [y]. */
    fun start(y: Float): Boolean {
        val row = rowAt(y)?.takeIf { isRow(it.key as String) } ?: return false
        dragged = row.key as String
        finger = y
        start = y
        hasMoved = false
        return true
    }

    fun move(by: Float) {
        finger += by
        if (abs(finger - start) > slop) hasMoved = true
        look()
    }

    /** Finds the spot under the finger; between rows and past the ends it stays the last one. */
    private fun look() {
        val key = dragged ?: return
        val row = rowAt(finger) ?: return
        val here = DropSpot(row.key as String, finger > row.offset + row.size / 2)
        spot = here.takeIf { it.key != key && canDrop(key, it) }
    }

    fun end(): Pair<String, DropSpot>? {
        val key = dragged
        val to = spot
        dragged = null
        spot = null
        return if (key != null && to != null) key to to else null
    }

    /** Where the line is, from the top of the list. */
    fun line(): Float? {
        val to = spot ?: return null
        val row = rows.firstOrNull { it.key == to.key } ?: return null
        return row.offset + (if (to.after) row.size else 0).toFloat()
    }

    /** How far the finger is into the edge the list scrolls at: up is negative, 0 when there is nothing to do. */
    private fun pull(): Float {
        if (dragged == null || !hasMoved) return 0f
        val (top, bottom) = list.layoutInfo.run { viewportStartOffset + edge to viewportEndOffset - edge }
        return when {
            finger < top && list.canScrollBackward -> finger - top
            finger > bottom && list.canScrollForward -> finger - bottom
            else -> 0f
        }
    }

    internal val isPulling by derivedStateOf { pull() != 0f }

    /** Near the top or bottom the list goes on, faster the closer. */
    internal suspend fun scroll() {
        while (isPulling) {
            withFrameNanos {}
            list.scrollBy(pull().coerceIn(-edge, edge) / 6)
            look()
        }
    }
}

@Composable
fun rememberDragOrder(
    list: LazyListState,
    isRow: (String) -> Boolean,
    canDrop: (String, DropSpot) -> Boolean,
): DragOrder =
    remember(list) { DragOrder(list) }.apply {
        this.isRow = isRow
        this.canDrop = canDrop
    }

/** On the list itself, which must not scroll by the finger while something is dragged. */
fun Modifier.dragOrder(
    drag: DragOrder,
    onDrop: (String, DropSpot) -> Unit,
) = composed {
    with(LocalDensity.current) {
        drag.edge = 56.dp.toPx()
        drag.slop = 8.dp.toPx()
    }
    val haptics = LocalHapticFeedback.current
    val drop by rememberUpdatedState(onDrop)
    LaunchedEffect(drag.isPulling) { drag.scroll() }
    pointerInput(drag) {
        detectDragGesturesAfterLongPress(
            onDragStart = {
                if (drag.start(it.y)) haptics.performHapticFeedback(HapticFeedbackType.LongPress)
            },
            onDragEnd = { drag.end()?.let { (key, spot) -> drop(key, spot) } },
            onDragCancel = { drag.end() },
        ) { change, by ->
            if (drag.dragged != null) {
                change.consume()
                drag.move(by.y)
            }
        }
    }
}

/** Fades the row that is dragged: what moves is its name, in the [DragOverlay]. */
fun Modifier.dragRow(
    drag: DragOrder,
    key: String,
) = graphicsLayer { alpha = if (drag.dragged == key) 0.4f else 1f }

/**
 * Over the list: the name of the row under the finger and the line where it goes. Not part of the row, which is
 * gone as soon as the list has scrolled away from it.
 */
@Composable
fun DragOverlay(
    drag: DragOrder,
    nameOf: (String) -> String,
) {
    val key = drag.dragged ?: return
    val p = palette
    Box(
        Modifier.fillMaxSize().clipToBounds().drawWithContent {
            drawContent()
            drag.line()?.let { drawLine(p.ink, Offset(0f, it), Offset(size.width, it), 2.dp.toPx()) }
        },
    ) {
        Text(
            nameOf(key),
            Modifier
                .graphicsLayer { translationY = drag.finger - size.height / 2 }
                .fillMaxWidth()
                .background(p.panel)
                .padding(horizontal = Side, vertical = 16.dp),
            p.ink,
            style = Type.title,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
    }
}
