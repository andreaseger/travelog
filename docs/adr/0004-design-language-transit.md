# Transit: a design language borrowed from station signage

> Superseded by [ADR 0007](0007-design-language-quiet.md) (Quiet).

Travelog is designed like station signage in Seoul and Tokyo. Each Stop gets a metro line colour and a two-digit code. Times, codes and money are set in mono, like a departure board. Section labels sit on black tabs. Surfaces are flat and square with 2 px ink outlines and no shadows. One sign blue marks actions, and sign yellow marks only Now and Next up. Type is Overpass (drawn from highway signage) and Overpass Mono, with Noto Sans for Japanese, Korean and Chinese place names. Icons are Material Symbols Sharp. The full rules are in [docs/design/design-language.md](../design/design-language.md), and the tokens are in `apps/web/src/design/`.

Transit fits the product. A long trip already reads like a metro map: Stops in order joined by Legs. On the trip the app is used outdoors, in bright sun, on the move, often to check a departure. High contrast, large mono times and colour-plus-number Stop codes serve exactly that. The line colours also give the three zoom levels (Route, Destination board, Day Plans) one visual thread, because a Visit's pictogram on a Day Plan has the same colour as its Stop on the Route.

## Considered options

Five directions were drawn side by side on the design canvas, each with the same Today screen, Route strip, colours and type:

- **Harbour:** friendly and calm. Sea teal for actions, rounded white cards on a grey ground, Figtree. Pleasant, but generic. Nothing in it is specific to travel, and soft cards waste space on long Day Plans.
- **Planner:** a paper planner, with a dot grid, serif headings, a rubber-stamp "Booked" and highlighter Conflicts. Charming on desktop, but the texture and serifs lose contrast in sunlight and feel busy at phone size.
- **Trail:** outdoor-gear style, with condensed uppercase Archivo and safety orange. It suits hikes, but most of these trips are cities and trains.
- **Quiet:** a dense, monochrome Swiss tool using Inter, with status shown by shape. This was the runner-up and close to Transit in spirit. It was dropped because without line colours, the Stops on a 50-night trip no longer stand apart at a glance. Its rules survive inside Transit: status is never shown by colour alone, and hairlines separate rows.
- **Transit:** chosen.

## Consequences

- **Twelve line colours, assigned in order and repeated:** Stops 1 and 13 share a colour, so the two-digit code always goes with the colour. All twelve pass AA with white text and against the dark ground; any new colour must too.
- **Yellow stays scarce:** sign yellow is only for Now and Next up. Using it for highlights or warnings would destroy its meaning.
- **Google map style:** the base map has to be restyled in greys (a cloud map style), so that only our lines and markers carry colour.
- **Fonts are loaded from Google Fonts and cached by the service worker for offline use.** The Noto CJK families are large. Google Fonts already splits them into `unicode-range` slices, so only the characters on screen download. Request each family only when a trip has places in that script.
- **The name is still open.** The design language doesn't depend on it, and neither does the logo (a luggage tag, decision 74), which has no letters. The wordmark is plain Overpass 800 next to the mark until there is a name.
