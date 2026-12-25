package io.a6.travelog.ui

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.location.LocationRequest
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts.RequestMultiplePermissions
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.compose.LifecycleStartEffect
import io.a6.travelog.rules.LatLng

private val PERMISSIONS =
    arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION)

/** Where you are, and how to ask for it. */
class MyLocation(
    val at: LatLng?,
    /** Asks Android the first time. */
    val ask: () -> Unit,
)

/** Your location while [wanted], the screen is on, and you allowed it. */
@Composable
fun rememberMyLocation(wanted: Boolean): MyLocation {
    val context = LocalContext.current
    var allowed by rememberSaveable { mutableStateOf(context.mayLocate()) }
    val permission =
        rememberLauncherForActivityResult(RequestMultiplePermissions()) { granted ->
            allowed = granted.any { it.value }
        }
    return MyLocation(rememberLocation(allowed && wanted)) {
        if (context.mayLocate()) allowed = true else permission.launch(PERMISSIONS)
    }
}

private fun Context.mayLocate() = PERMISSIONS.any { checkSelfPermission(it) == PackageManager.PERMISSION_GRANTED }

@SuppressLint("MissingPermission")
@Composable
private fun rememberLocation(allowed: Boolean): LatLng? {
    val context = LocalContext.current
    var location by remember { mutableStateOf<LatLng?>(null) }
    LifecycleStartEffect(allowed) {
        val manager = context.getSystemService(LocationManager::class.java)
        val listener = LocationListener { at: Location -> location = LatLng(at.latitude, at.longitude) }
        val provider = LocationManager.FUSED_PROVIDER
        if (allowed && context.mayLocate() && manager.hasProvider(provider)) {
            manager.getLastKnownLocation(provider)?.let(listener::onLocationChanged)
            val request =
                LocationRequest
                    .Builder(5_000)
                    .setQuality(LocationRequest.QUALITY_BALANCED_POWER_ACCURACY)
                    .setMinUpdateDistanceMeters(10f)
                    .build()
            manager.requestLocationUpdates(provider, request, context.mainExecutor, listener)
        }
        onStopOrDispose { manager.removeUpdates(listener) }
    }
    return location
}
