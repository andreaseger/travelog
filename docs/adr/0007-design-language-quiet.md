# Quiet: the interface stays out of the way of the trip

Supersedes [ADR 0004](0004-design-language-transit.md) (Transit).

Travelog is monochrome: Inter, hairlines, no tiles, chips or frames. Certainty is shown by ink (booked solid, planned outlined, idea dotted, past grey). Blue marks only what is happening now, red only a problem. The full rules are in [docs/design/design-language.md](../design/design-language.md).

Transit looked good on the drawing board and didn't hold up in use. Its bold outlines, coloured tiles, caps labels and filled chips were heavy on every screen, most of all in forms and in dark mode, and drew the eye to the interface instead of the places and days. Softening the outlines (decision 75) helped but didn't change that: the weight was the style.

ADR 0004 dropped Quiet because, without line colours, the Stops of a long Trip no longer stand apart at a glance. Two things answer that now: the **night bar**, which shows each Stop by its length, number and name in the top bar, and **coloured Stops** as a personal setting, off by default.

## Considered options

- **Soften Transit further:** each step made it less Transit without making it calm.
- **Quiet with Stop colours always on:** colour then says nothing about now or problems. Kept as a setting, with four colours that stay clear of blue and red.
- **Twelve Stop colours, as before:** too many to tell apart, and several were near blue or red. The number identifies a Stop; the colour only has to differ from its neighbours.
- **Status chips with words in lists:** the same word down a whole column. Marks with a tooltip instead; the word is on the page of the thing itself.

## Consequences

- **Marks have to be learned.** The status picker and detail pages pair them with their word, and tooltips and accessible names carry it in lists. Phones have no tooltips, so a row must open a page with the word.
- **Scarcity is the rule to defend.** A new feature gets no colour of its own, and at most one black button per screen.
- **The night bar has no answer yet for very long Trips** (postponed); it scrolls meanwhile.
- **Fonts:** Inter replaces Overpass and Overpass Mono, self-hosted as before. Noto Sans for local script stays.
- Transit's findings that aren't about style stay valid: layout breakpoints, foldables, drag and keyboard behaviour, offline states, motion.
