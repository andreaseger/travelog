package io.a6.travelog.ui

import androidx.compose.foundation.gestures.detectDragGesturesAfterLongPress
import androidx.compose.foundation.gestures.scrollBy
import androidx.compose.foundation.lazy.LazyListState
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
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.unit.dp
import androidx.compose.ui.zIndex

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

    /** Of the finger, from the top of the list, and of where it took the row. */
    private var finger by mutableFloatStateOf(0f)
    private var grip = 0f

    internal var isRow: (String) -> Boolean = { false }
    internal var canDrop: (String, DropSpot) -> Boolean = { _, _ -> false }

    private val rows get() = list.layoutInfo.visibleItemsInfo

    private fun rowAt(y: Float) = rows.firstOrNull { y >= it.offset && y < it.offset + it.size }

    /** Whether there is a row to drag at [y]. */
    fun start(y: Float): Boolean {
        val row = rowAt(y)?.takeIf { isRow(it.key as String) } ?: return false
        dragged = row.key as String
        finger = y
        grip = y - row.offset
        return true
    }

    fun move(by: Float) {
        finger += by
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

    /** How far the row on the way is from its own place. */
    fun offsetOf(key: String) = rows.firstOrNull { it.key == key }?.let { finger - grip - it.offset } ?: 0f

    /** Where the line is, from the top of the row on the way, which would cover it otherwise. */
    fun lineFromDragged(): Float? {
        val to = spot ?: return null
        val row = rows.firstOrNull { it.key == to.key } ?: return null
        return row.offset + (if (to.after) row.size else 0) - (finger - grip)
    }

    /** How far the finger is into the edge the list scrolls at: up is negative, 0 when there is nothing to do. */
    private fun pull(): Float {
        if (dragged == null) return 0f
        val (top, bottom) = list.layoutInfo.run { viewportStartOffset + EDGE to viewportEndOffset - EDGE }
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
            list.scrollBy(pull().coerceIn(-EDGE, EDGE) / 6)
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

/** On a row: it follows the finger while it is dragged, with the line where it goes. */
@Composable
fun Modifier.dragRow(
    drag: DragOrder,
    key: String,
): Modifier {
    val p = palette
    val isDragged = drag.dragged == key
    return this
        .zIndex(if (isDragged) 1f else 0f)
        .graphicsLayer {
            if (isDragged) {
                translationY = drag.offsetOf(key)
            }
        }.drawWithContent {
            if (isDragged) drawRect(p.panel)
            drawContent()
            val y = if (isDragged) drag.lineFromDragged() else null
            if (y != null) drawLine(p.ink, Offset(0f, y), Offset(size.width, y), 2.dp.toPx())
        }
}

/** In pixels. */
private const val EDGE = 160f
