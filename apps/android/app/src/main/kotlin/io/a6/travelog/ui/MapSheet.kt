package io.a6.travelog.ui

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.Orientation
import androidx.compose.foundation.gestures.draggable
import androidx.compose.foundation.gestures.rememberDraggableState
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.layout
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.positionInWindow
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import kotlin.math.abs
import kotlin.math.roundToInt

/** How far up a sheet over the map is: one line, half of the screen, or all but a strip of the map. */
enum class SheetHeight(
    val words: String,
) {
    PEEK("Lowest"),
    HALF("Half"),
    FULL("Full"),
}

private val PEEK = 92.dp

/** What stays of the map above a sheet that is all the way up. */
private val STRIP = 48.dp

/**
 * A map with a sheet over it. Its [head] drags it to one of three heights; a tap on the handle does too. With the
 * phone half open on a table the map stands on the upper half and the sheet lies on the lower one.
 */
@Composable
fun MapSheet(
    height: SheetHeight,
    onHeight: (SheetHeight) -> Unit,
    map: @Composable BoxScope.() -> Unit,
    head: @Composable RowScope.() -> Unit,
    modifier: Modifier = Modifier,
    content: @Composable BoxScope.() -> Unit,
) {
    val fold = rememberFold()
    var top by remember { mutableFloatStateOf(0f) }
    val density = LocalDensity.current
    val coroutines = rememberCoroutineScope()
    BoxWithConstraints(modifier.onGloballyPositioned { top = it.positionInWindow().y }) {
        val all = constraints.maxHeight.toFloat()
        val lower = fold?.let { all - (it.bottom - top) }?.takeIf { it > 0 && it < all }

        fun heightOf(to: SheetHeight) =
            with(density) {
                when {
                    lower != null -> lower
                    to == SheetHeight.PEEK -> PEEK.toPx()
                    to == SheetHeight.HALF -> all / 2
                    else -> all - STRIP.toPx()
                }
            }
        val target = heightOf(height)
        val shown = remember { Animatable(target) }
        LaunchedEffect(target) { shown.animateTo(target, tween(200)) }
        // The map ends where the sheet rests. Under a sheet that is all the way up it stays as it was at half.
        val above = all - minOf(target, heightOf(SheetHeight.HALF)) - if (lower != null) fold.height() else 0
        Box(
            Modifier.fillMaxWidth().height(with(density) { above.coerceAtLeast(0f).toDp() }),
            content = map,
        )
        val drag =
            rememberDraggableState { by ->
                val range = heightOf(SheetHeight.PEEK)..heightOf(SheetHeight.FULL)
                coroutines.launch { shown.snapTo((shown.value - by).coerceIn(range)) }
            }
        Column(
            Modifier
                .align(Alignment.BottomCenter)
                .fillMaxWidth()
                .layout { measurable, room ->
                    // Read here, so a drag only lays out again and composes nothing.
                    val now = shown.value.roundToInt().coerceIn(0, room.maxHeight)
                    val sheet = measurable.measure(room.copy(minHeight = now, maxHeight = now))
                    layout(sheet.width, now) { sheet.place(0, 0) }
                }.clip(RoundedCornerShape(topStart = 4.dp, topEnd = 4.dp))
                .background(palette.ground)
                // The map below takes none of its touches.
                .pointerInput(Unit) {},
        ) {
            Line()
            Column(
                Modifier.draggable(
                    drag,
                    Orientation.Vertical,
                    enabled = lower == null,
                    onDragStopped = { speed ->
                        val going = shown.value - speed * 0.15f
                        val to = SheetHeight.entries.minBy { abs(heightOf(it) - going) }
                        if (to == height) shown.animateTo(target, tween(200)) else onHeight(to)
                    },
                ),
            ) {
                if (lower == null) {
                    Box(
                        Modifier
                            .fillMaxWidth()
                            .height(20.dp)
                            .clickable(role = Role.Button) {
                                onHeight(if (height == SheetHeight.HALF) SheetHeight.FULL else SheetHeight.HALF)
                            }.semantics {
                                contentDescription = "Sheet height"
                                stateDescription = height.words
                            },
                        Alignment.Center,
                    ) {
                        Box(
                            Modifier
                                .width(36.dp)
                                .height(4.dp)
                                .clip(RoundedCornerShape(2.dp))
                                .background(palette.past),
                        )
                    }
                }
                Row(
                    Modifier.fillMaxWidth().heightIn(min = 48.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    content = head,
                )
                Line()
            }
            Box(Modifier.weight(1f).fillMaxWidth(), content = content)
        }
    }
}
