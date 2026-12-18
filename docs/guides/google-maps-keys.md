# Get the Google Maps keys

Travelog works without Google: you get a schematic map, and Ideas come from pasted Google Maps links or are added by hand. With two keys it gets the real map, place search, opening hours, travel times between Visits and city suggestions beyond the bundled list (ADR 0002).

| Setting                 | Used for                                         | APIs                       | Seen by                             |
| ----------------------- | ------------------------------------------------ | -------------------------- | ----------------------------------- |
| `GOOGLE_MAPS_API_KEY`   | The map in the browser                           | Maps JavaScript API        | Every browser that opens the app    |
| `GOOGLE_SERVER_API_KEY` | Place search, opening hours, travel times, city suggestions | Places API (New), Routes API | Only the server        |

Keep them as two keys: the browser key is public by nature, so it may only draw maps.

## What it costs

Google Maps Platform needs a billing account with a card, but each API has a free monthly allowance per SKU: 10,000 calls for Essentials, 5,000 for Pro, 1,000 for Enterprise ([pricing categories](https://developers.google.com/maps/billing-and-pricing/pricing-categories)). One person planning a trip stays far below that. The steps below add a budget alert and daily caps so a bug or a leaked key can't run up a bill.

## Steps

1. **Project.** Open the [Google Cloud console](https://console.cloud.google.com/), create a project (e.g. `travelog`) and select it.
2. **Billing.** Billing → link a billing account (create one with your card if you have none).
3. **APIs.** APIs & Services → Library: enable **Maps JavaScript API**, **Places API (New)** and **Routes API**. Not the legacy "Places API", "Directions API" or "Distance Matrix API".
4. **Browser key.** APIs & Services → Credentials → Create credentials → API key. Edit it:
   - Name: `travelog browser`.
   - Application restrictions: **Websites**. Add your app's address with `/*`, e.g. `https://travelog.example.ts.net/*`, and `http://localhost:5173/*` for development.
   - API restrictions: **Restrict key** → Maps JavaScript API only.
5. **Server key.** Create a second API key:
   - Name: `travelog server`.
   - Application restrictions: **IP addresses** with your server's public outgoing IP if it is fixed; otherwise **None** (the key never leaves the server).
   - API restrictions: **Restrict key** → Places API (New) and Routes API.
6. **Daily caps.** APIs & Services → each of the three APIs → Quotas & system limits: lower the per-day request limits (e.g. 500 a day for Places and Routes, 1,000 map loads). Unlike a budget, a quota is a hard stop.
7. **Budget alert.** Billing → Budgets & alerts → a monthly budget of a few euros with email alerts at 50 % and 100 %. It only warns; the caps in step 6 are what stop spending.
8. **Configure Travelog.**

   ```sh
   GOOGLE_MAPS_API_KEY=AIza…browser
   GOOGLE_SERVER_API_KEY=AIza…server
   ```

   On start the server stops printing "GOOGLE_SERVER_API_KEY not set". The map switches to Google on the next page load, and Add Idea offers place search.

Never commit the keys. In k8s put them in a Secret; locally in an env file under `.data/` (ignored by git).

## Check it

- Open a Trip's Board: the map shows Google tiles, and searching "ramen" near a Destination returns places.
- Add a Stop and type "Pingyao" as the new Destination's name: after the listed cities, Google's suggestions appear, marked "Google Maps". They are only asked for when the list has no good match, from three letters on.
- Open a Day Plan with two Visits: the Hop between them shows a transit time instead of an estimate.
- If the map shows "For development purposes only" or stays grey, the browser console names the problem: usually the referrer restriction doesn't match the address, or the Maps JavaScript API isn't enabled.
