# Bringing the app to Quiet

A working plan, deleted when the restyle is done (then also drop its mention in `CLAUDE.md` and `design-language.md`). The rules are in [design-language.md](design-language.md); this says in which order, and what each old thing becomes.

**Restyle, don't redesign.** Behaviour, routes, data and component structure stay as they are on `dev`, except for what is listed under "What changes besides the look". Newer features win over the boards: where a screen has something no board shows, apply the rules and keep the feature.

## How

- One branch for steps 1–8, merged as a whole: with only the tokens changed, every screen looks broken, and `dev` is the app in daily use.
- Start after **Stopovers on the Route** and **settings that inherit** are merged. Both change the Route list, Leg forms, map lines and settings pages.
- Each step: `bun run check`, the tests of what it touches, and `shot.ts` screenshots in light and dark, desktop and phone, next to the board. Look at them; a passing test says nothing about the look.
- Use the demo Trip and a long real-size one (`seed-trek.ts`, or `:long` in `shot.ts`). Screenshots of real Trips stay on the machine.

## Tokens: old to new

| Transit | Quiet |
|---|---|
| `--ground`, `--panel`, `--ink`, `--muted`, `--line` | same names, new values |
| `--line-strong` | `--rule` under fields and around what floats; otherwise nothing or `--line` |
| `--sign-blue` (36 uses) | `--ink` for actions, links and selection. **Not** `--now` |
| `--sign-blue-hover`, `--on-sign-blue` | the hover mixes; `--ground` |
| `--sign-yellow`, `--on-sign-yellow` | `--now`, `--on-now`; as text colour more often than as a fill |
| `--info-tint` | `--panel` |
| `--booked`, `--planned`, `--cancelled` | gone: `--ink` or `--muted`, the shape says it |
| `--conflict`, `--on-conflict`, `--conflict-tint` | `--problem`, `--on-problem`, `--problem-tint` |
| `--focus`, 3 px | `--ink`, 2 px |
| `--stop-1` … `--stop-12`, `--on-stop` | `--stop-1` … `--stop-4` behind the setting; `--ground` on them |
| `--outline` (2 px, 33 uses) | mostly gone; check each |
| `--outline-quiet` (49 uses) | mostly gone: space or a hairline |
| `--font-mono`, `--text-mono*` | Inter; `tnum` where figures stand in a column |
| `--text-label`, `--text-display` | gone: Heading 2 or Small, no capitals |
| `--radius-s/m/l` | one radius, 4 px |
| new | `--past`, `--land`, `--sea`, `--road`, `--text-time` |

Remove the old names instead of keeping aliases, so nothing is missed: `grep -rE "sign-|line-strong|outline-quiet|font-mono|info-tint|on-stop|Overpass" apps/web` is empty at the end.

A Stop's colour is best resolved in one place: `data-stops="coloured"` on `<html>` and a custom property such as `--stop` set from the Stop's number, falling back to `--ink`. Maps that draw on canvas need the raw value from `tokens.ts`, so replace `lineColourForStop(n)` with one function that knows the setting and the mode.

## Steps

1. **Foundation:** `tokens.css`, `tokens.ts`, `base.css`, fonts. `@fontsource-variable/inter` replaces both Overpass packages; drop the middle-dot workaround. Use the `opsz` cut if its size is fine for the precache. Icons at weight 300, filled ones at 400. `theme-color` in `index.html` once per colour scheme, matching `--ground`; `vite.config.ts` too.
2. **Components and `/kit`:** the boards Controls, Menus, States.
   - `StatusChip` → a mark (`StatusMark`) with an optional word; add "No booking needed" as a circle with a tick.
   - `PriorityChip` → text. `Pictogram` → a bare icon. `StopCode` → the plain number. `LabelTab` → a normal heading; its `now` variant → blue text.
   - `IconButton` already has tooltips: use the same one for marks and night blocks.
   - Rename the kit page's title, and check it in both modes before going on: it catches most mistakes cheaply.
3. **Shells:** top bar, night bar in place of `RouteStrip`, menu, sync, `PhoneShell`. `DesktopShell`'s breadcrumb and Route button become Trip name, Route and the current Stop. Update "route strip" in the product spec to the night bar.
4. **Stop view:** `ScopeRow` moves into the night bar's place on desktop, still a drop target (`data-drop-date`); the phone keeps its row. Then the lists, Day Plan, details, search field, reach.
5. **Route:** timeline, Leg details, Stopovers, Stays, To-dos, Notes, Ideas view, New Stop.
6. **Maps:** `lineStyle.ts`, `MarkerView`, `openStyle.ts` (greys, fewer labels), schematic map. The Google style is unused without keys, so change its colours only.
7. **Phone:** Today with Next up, Show driver, Out now, More, sheets.
8. **The rest:** Trip settings, Settings (with Appearance), Trips, Inbox, sign-in, share pages, consent page, errors and empty states.
9. **After the merge:** remove dead CSS and packages, this file, and the items under "Look" in `TODO.md` that no longer apply.

## What changes besides the look

- **Top bar:** the logo goes; Inbox, Share and settings move into the menu; sign out too.
- **Night bar:** blocks are links to days. New behaviour, so it needs an e2e test: the name opens the Stop, a block opens that day.
- **Skip and "Move to another day"** move into the row's ··· menu; mark done stays visible on the phone.
- **Two new personal settings:** theme (today only a switch on `/kit`) and Stops monochrome or coloured. They belong to the user, not the Trip and not the server-wide defaults (`trip_defaults`). Keep a local copy so the first paint has the right theme, also offline.
- **Settings page:** the sections and names in "Settings" of the design language. What a board shows and the app can't do yet (for example a list of connected agents) is left out, not faked.

## Easy to get wrong

- Blue on a link, a selected row or a button. Blue is only now.
- A black button for every "Add". They are a `+` beside the heading.
- Status marks without a tooltip and accessible name. Several e2e tests look for the words "Booked" or "Synced"; let them find the accessible name, and don't put the words back.
- Old outlines turned into grey boxes. Most should become space or one hairline.
- `--past` as text colour: it fails contrast, use `--muted`.
- `lang` lost on local names when rows are rebuilt.
- Hover-only things on touch screens and tablets.
