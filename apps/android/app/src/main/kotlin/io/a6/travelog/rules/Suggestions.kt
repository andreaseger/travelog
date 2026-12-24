package io.a6.travelog.rules

import io.a6.travelog.data.Idea
import io.a6.travelog.data.Suggestion

// Going through a city's suggested Ideas, as on the web (features/suggestions/logic.ts).

/** The kinds, in the guide's order. */
val suggestionKinds =
    mapOf("see" to "See", "do" to "Do", "buy" to "Buy", "eat" to "Eat", "drink" to "Drink", "sleep" to "Sleep")

/** What stands under one heading; [isDistrict] for a part of a big city. */
data class SuggestionGroup(
    val title: String?,
    val isDistrict: Boolean,
    val list: List<Suggestion>,
)

/** A big city by district, the nearest first; any other by the guide's own headings. */
fun groupSuggestions(
    list: List<Suggestion>,
    city: String,
): List<SuggestionGroup> {
    val byDistrict = list.any { it.district != null }
    return list
        .groupBy { if (byDistrict) it.district ?: city else it.section }
        .map { (title, group) -> SuggestionGroup(title, byDistrict, group) }
}

/** Those with every word of [typed], in any script; those with it in the name first. */
fun searchSuggestions(
    list: List<Suggestion>,
    typed: String,
): List<Suggestion> {
    val has = matcher(typed)
    return list
        .filter { has(listOf(it.name, it.localName, it.district, it.section, it.description)) }
        .sortedByDescending { has(listOf(it.name, it.localName)) }
}

/** The Idea a suggestion is already: added from here, or one the server recognised. */
fun Suggestion.ideaIn(ideas: List<Idea>) = ideas.find { it.placeRef == ref || it.id == ideaId }
