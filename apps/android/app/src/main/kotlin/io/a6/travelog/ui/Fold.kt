package io.a6.travelog.ui

import android.graphics.Rect
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.window.layout.FoldingFeature
import androidx.window.layout.WindowInfoTracker

/** Where the screen bends, in the window's pixels, while the phone stands half open like a laptop; else null. */
@Composable
fun rememberFold(): Rect? {
    val context = LocalContext.current
    val layouts = remember(context) { WindowInfoTracker.getOrCreate(context).windowLayoutInfo(context) }
    val layout by layouts.collectAsStateWithLifecycle(null)
    return layout
        ?.displayFeatures
        .orEmpty()
        .filterIsInstance<FoldingFeature>()
        .find {
            it.state == FoldingFeature.State.HALF_OPENED && it.orientation == FoldingFeature.Orientation.HORIZONTAL
        }?.bounds
}
