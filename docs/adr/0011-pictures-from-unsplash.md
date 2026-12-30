# Pictures come from Unsplash, picked by hand

A Trip, a Destination, a day and an Idea can each have a **Picture** from [Unsplash](https://unsplash.com). A person looks for it, with the name already typed in, and picks it with one tap, in the web app or the Android app. Nothing gets a Picture by itself.

## How it works

- **Only the server knows the key** (`UNSPLASH_ACCESS_KEY`). The apps ask the server, `GET /api/pictures?q=`, and send back only the **id** of the photo; the server looks up the rest. So no key is in the Android app or the web page, and nobody can store an address of their own choosing. Without a key the buttons are gone, and Pictures picked before still show.
- **What is stored** is a small JSON value in a `picture` column (`packages/domain/src/rules/pictures.ts`): the photo's id, its address, its colour, its description and the photographer. No file.
- **The images come straight from Unsplash** in the size they are shown in. Unsplash asks for that: it counts views by its own address, whose `ixid` has to stay. The server never touches an image. While one loads, and offline, its colour stands in. The Android app keeps the ones it has seen for as long as Unsplash allows.
- **The free demo key is enough:** 50 requests an hour. A search runs when it is asked for, not while someone types, and the server remembers it for a day. Images don't count.
- **What Unsplash asks for in return:** the photographer and Unsplash are named with links wherever a Picture is shown large, and the server reports each pick (`download_location`).

## Borrowing

A few picks go a long way, because what has no Picture of its own borrows one:

- a **day** from its first Visit with one that isn't skipped,
- a **Trip** from its first Stop with one.

A borrowed one says so ("from Osaka Castle"). It is worked out when it is read and never stored. A Stop shows its Destination's, and an Idea's is the same on every Trip.

## Considered options

- **The key in the apps.** It could be read out of the APK and the page, and then used up by others.
- **Filling them in automatically.** The first hit for a small temple is often another temple, and every Trip would look like a brochure.
- **Copies on the server.** They would work offline everywhere, but Unsplash's terms ask for its own address.
- **Google's or Wikimedia's photos of a place.** Google's may not be kept and cost money; Wikimedia's are of the right place more often, but uneven, and each has its own licence to show. Wikimedia could be added beside Unsplash later.
- **Your own photos.** Another thing altogether: storage, sizes, backups. Not now.

## Consequences

- Whoever opens a Trip, or its Share link, asks Unsplash's servers for the images.
- **MCP has no Pictures**, neither to read nor to set: they are for looking at.
- A photo that is taken off Unsplash leaves its colour behind until another is picked.
