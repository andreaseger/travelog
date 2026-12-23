package io.a6.travelog.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.Text
import androidx.compose.material3.TextField
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.core.net.toUri
import io.a6.travelog.R
import io.a6.travelog.data.InboxItem
import io.a6.travelog.data.Paths
import io.a6.travelog.data.Write
import io.a6.travelog.rules.sharedItem
import io.a6.travelog.rules.stopsOn
import io.a6.travelog.rules.with
import kotlinx.serialization.builtins.ListSerializer

/** Links and notes saved on the way; they become Ideas on the web. */
@Composable
fun InboxScreen(scope: TripScope) {
    val answer by scope.app.answer(
        Paths.inbox(scope.tripId),
        ListSerializer(InboxItem.serializer()),
        List<InboxItem>::with,
    )
    val context = LocalContext.current
    var text by rememberSaveable { mutableStateOf("") }

    fun save() {
        val shared = sharedItem(null, text) ?: return
        val hint =
            scope.trip
                .stopsOn(scope.now.date)
                .lastOrNull()
                ?.destinationId
        val item = InboxItem(newKey(), shared.url, shared.title, shared.text, hint)
        scope.app.write(Write.AddToInbox(item.id, scope.tripId, item))
        text = ""
    }
    Column(Modifier.fillMaxSize()) {
        TopBar(scope.app, "Inbox")
        Row(Modifier.padding(start = Side, end = 8.dp, bottom = 12.dp), Arrangement.Start, Alignment.CenterVertically) {
            TextField(text, { text = it }, Modifier.weight(1f), label = { Text("Note or link") }, maxLines = 4)
            IconAction(R.drawable.ic_send, "Save to the Inbox", onClick = ::save)
        }
        val items = answer.value?.filter { it.convertedIdeaId == null }
        when {
            items == null -> {
                if (answer.pending) Loading() else Empty("The Inbox isn't on the phone", answer.problem.orEmpty())
            }

            items.isEmpty() -> {
                Empty(
                    "The Inbox is empty",
                    "Share a link to Travelog from any app, or note something here. It becomes an Idea on the web.",
                )
            }

            else -> {
                LazyColumn(Modifier.fillMaxSize()) {
                    items(items, key = { it.id }) { item ->
                        val hint =
                            scope.trip.destinations
                                .find { it.id == item.destinationHintId }
                                ?.name
                        val site =
                            item.url
                                ?.toUri()
                                ?.host
                                ?.removePrefix("www.")
                        ListRow(
                            item.title ?: item.text ?: item.url.orEmpty(),
                            meta =
                                listOfNotNull(hint, site, item.text.takeIf { item.title != null })
                                    .joinToString(" · "),
                            onClick = item.url?.let { url -> { context.open(url.toUri()) } },
                            trailing =
                                item.url?.let {
                                    {
                                        Symbol(
                                            R.drawable.ic_open_in_new,
                                            label = "Opens the link",
                                            modifier = Modifier.padding(12.dp),
                                            size = 20.dp,
                                            tint = palette.muted,
                                        )
                                    }
                                },
                        )
                    }
                }
            }
        }
    }
}
