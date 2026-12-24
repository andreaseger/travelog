package io.a6.travelog.ui

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import io.a6.travelog.R
import io.a6.travelog.data.Document
import io.a6.travelog.data.Documents
import io.a6.travelog.data.Idea
import io.a6.travelog.data.Overview
import io.a6.travelog.data.Paths
import io.a6.travelog.rules.dayText
import io.a6.travelog.rules.destinationOf
import io.a6.travelog.rules.plural
import io.a6.travelog.rules.with
import kotlinx.serialization.builtins.ListSerializer

/** The Trip's Documents; none on a server without Paperless. */
@Composable
fun documentsOf(scope: TripScope): List<Document> {
    val answer by scope.app.answer(Paths.documents(scope.tripId), Documents.serializer())
    return answer.value?.documents.orEmpty()
}

/** The Documents of a Stay, a Leg Option or an Idea, to open. Nothing when there are none. */
@Composable
fun DocumentRows(
    scope: TripScope,
    ownerType: String,
    ownerId: String?,
    documents: List<Document> = documentsOf(scope),
) = Column {
    for (document in documents.filter { it.ownerType == ownerType && it.ownerId == ownerId }) {
        DocumentRow(scope, document)
    }
}

@Composable
private fun DocumentRow(
    scope: TripScope,
    document: Document,
    owner: String? = null,
) {
    val opening by scope.app.openingDocument.collectAsStateWithLifecycle()
    val now = opening?.takeIf { it.id == document.id }
    DisposableEffect(document.id) { onDispose { scope.app.forgetDocumentProblem(document.id) } }
    val meta =
        if (now != null && now.problem == null) {
            "Downloading" + now.progress?.let { ", $it %" }.orEmpty()
        } else {
            listOfNotNull(
                owner,
                document.kind,
                document.pages?.takeIf { it > 0 }?.let { plural(it, "page") },
                document.date?.let(::dayText),
            ).joinToString(" · ")
        }
    ListRow(
        document.title,
        meta = meta,
        problem = now?.problem,
        leading = {
            Symbol(if (document.isImage) R.drawable.ic_image else R.drawable.ic_description, tint = palette.muted)
        },
        onClick = { scope.app.openDocument(scope.tripId, document) },
    )
}

private val Document.isImage get() = mime.startsWith("image/")

private val Document.kind
    get() =
        when {
            isImage -> "Photo"
            mime == "application/pdf" -> "PDF"
            else -> "File"
        }

/** All of the Trip's: those of the Trip itself first, as they aren't found anywhere else. */
@Composable
fun DocumentsScreen(scope: TripScope) {
    val trip = scope.trip
    val answer by scope.app.answer(Paths.documents(scope.tripId), Documents.serializer())
    val ideas by scope.app.answer(Paths.ideas(scope.tripId), ListSerializer(Idea.serializer()), List<Idea>::with)
    Column(Modifier.fillMaxSize()) {
        TopBar(scope.app, "Documents", scope.pages::back)
        val documents = answer.value?.documents
        if (documents == null) {
            if (answer.pending) Loading() else Empty("Can't load the Documents", answer.problem.orEmpty())
            return@Column
        }
        if (documents.isEmpty()) {
            Empty("No Documents yet", "Add them on the web.")
            return@Column
        }
        LazyColumn(Modifier.fillMaxSize().navigationBarsPadding()) {
            items(documents.sortedBy { it.ownerType != "trip" }, key = { it.id }) {
                DocumentRow(scope, it, trip.ownerOf(it, ideas.value.orEmpty()))
            }
        }
    }
}

/** What it belongs to, as "Lantern Inn" or "Osaka → Kyoto"; null for the Trip. */
private fun Overview.ownerOf(
    document: Document,
    ideas: List<Idea>,
): String? {
    fun name(stopId: String?) =
        if (stopId == null) trip.homeName else destinationOf(stops.find { it.id == stopId })?.name
    val id = document.ownerId
    return when (document.ownerType) {
        "stay" -> {
            stops.flatMap { it.stays }.find { it.id == id }?.name
        }

        "legOption" -> {
            legs
                .find { leg -> leg.rides.any { it.optionId == id } }
                ?.let { "${name(it.fromStopId)} → ${name(it.toStopId)}" }
                ?: "A Leg"
        }

        "idea" -> {
            ideas.find { it.id == id }?.name
        }

        else -> {
            null
        }
    }
}

/** The chosen Leg Option that a Segment is part of. */
fun Overview.optionOf(segmentId: String) = legs.flatMap { it.rides }.find { segmentId in it.segmentIds }?.optionId
