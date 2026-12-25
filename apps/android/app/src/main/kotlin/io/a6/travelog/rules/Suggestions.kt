package io.a6.travelog.rules

import io.a6.travelog.data.Destination
import io.a6.travelog.data.Idea
import io.a6.travelog.data.Suggestion
import java.text.Normalizer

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

/**
 * Finds the Idea that a suggestion is already, as on the web (ideaFinder in packages/domain): the one with its
 * ref, or with its name in either script close by. When one of them has no spot, an Idea in the same city will
 * do, unless the guide lists the two in different districts: those are branches of a chain.
 */
class IdeaFinder(
    ideas: List<Idea>,
    private val destination: Destination,
) {
    private val byRef = ideas.associateBy { it.placeRef }
    private val byName =
        ideas
            .flatMap { idea -> namesOf(idea.name, idea.localName).map { it to idea } }
            .groupBy({ it.first }, { it.second })

    fun find(suggestion: Suggestion): Idea? =
        byRef[suggestion.ref]
            ?: namesOf(suggestion.name, suggestion.localName)
                .flatMap { byName[it].orEmpty() }
                .find { isSame(suggestion, it) }

    private fun isSame(
        suggestion: Suggestion,
        idea: Idea,
    ): Boolean {
        val (here, there) = listOf(suggestion.at, idea.at)
        if (here != null && there != null) return metersBetween(here, there) <= SAME_METERS
        val (own, other) = listOf(suggestion.ref, idea.placeRef).map(::districtOf)
        return isInCity(there, idea.destinationId, destination) && (own == null || other == null || own == other)
    }

    private companion object {
        /** Sources put a large place's pin at its gate or in its middle. */
        const val SAME_METERS = 1000.0
        val UNSAID = Regex("\\b(the|temple|shrine)\\b", RegexOption.IGNORE_CASE)
        val NOT_IN_NAMES = Regex("[^\\p{L}\\p{N}]+")

        /** The district page of the guide; null when a ref is from the city's page or another source. */
        fun districtOf(ref: String?) =
            ref?.takeIf { it.startsWith("wikivoyage:") }?.substringBefore('#')?.takeIf { '/' in it }

        /** "Sensō-ji", "Senso-ji Temple" and "The Sensoji" are one name. */
        fun namesOf(vararg names: String?) =
            names
                .mapNotNull { name -> name?.let { fold(it.replace(UNSAID, "")) } }
                .filter { it.isNotEmpty() }
                .distinct()

        /** As fold in packages/domain, without the spaces. */
        fun fold(name: String) =
            plain(Normalizer.normalize(name, Normalizer.Form.NFKD))
                .map { WHOLE[it] ?: "$it" }
                .joinToString("")
                .replace(NOT_IN_NAMES, "")

        /** Letters that don't come apart. */
        val WHOLE =
            mapOf('ß' to "ss", 'ø' to "o", 'ł' to "l", 'đ' to "d", 'æ' to "ae", 'œ' to "oe", 'ı' to "i")
    }
}
