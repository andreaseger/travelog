package io.a6.travelog

import android.content.Intent
import android.os.Bundle
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.lifecycle.lifecycleScope
import io.a6.travelog.data.InboxItem
import io.a6.travelog.data.Overview
import io.a6.travelog.data.Paths
import io.a6.travelog.data.Write
import io.a6.travelog.rules.Clock
import io.a6.travelog.rules.sharedItem
import io.a6.travelog.rules.stopsOn
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import java.util.UUID

/**
 * In the share menu: saves a link or text to the Inbox of the Trip opened last, with the current Destination
 * as a hint, and goes back at once. Works offline, like any change.
 */
class ShareActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        lifecycleScope.launch {
            Toast.makeText(applicationContext, save(), Toast.LENGTH_LONG).show()
            finish()
        }
    }

    /** Styled text is no String. */
    private fun textOf(extra: String) = intent.getCharSequenceExtra(extra)?.toString()

    private suspend fun save(): String {
        val shared =
            sharedItem(textOf(Intent.EXTRA_SUBJECT), textOf(Intent.EXTRA_TEXT))
                ?: return "The share had no link or text"
        val tripId = travelog.tripId.value ?: return "Open a Trip in Travelog once, then share again"
        val trip = travelog.observe(Paths.trip(tripId), Overview.serializer()).first().value
        val hint = trip?.stopsOn(Clock.now(trip).date)?.lastOrNull()?.destinationId
        val item = InboxItem(UUID.randomUUID().toString(), shared.url, shared.title, shared.text, hint)
        travelog.write(Write.AddToInbox(item.id, tripId, item))
        return "Saved to the Inbox${trip?.let { " of ${it.trip.name}" }.orEmpty()}"
    }
}
