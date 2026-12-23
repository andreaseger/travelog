# Documents live in Paperless; Travelog links to them

Supersedes the part of [ADR 0003](0003-typescript-stack-bun-hono-drizzle.md) that keeps attachments on Travelog's own volume.

Booking confirmations and tickets already end up in the user's Paperless-ngx, which reads, tags, finds and backs them up. Travelog therefore stores no files. A `document` row links a document in Paperless to a Stay, a Leg Option, an Idea or the whole Trip, with a copy of its title, type, pages, size and date so that lists don't depend on Paperless. Uploads go to Paperless too.

The browser only ever talks to Travelog. The server fetches files with the token of a Paperless user of its own, and serves one only through a link in a Trip that the reader belongs to, by the id of the link. Only the user named in `PAPERLESS_USER` gets to know what else is in Paperless: search, suggestions, the Inbox and linking are theirs.

## Considered options

- **Files on Travelog's volume** (the plan so far): a second place for the same files, with its own backup, text recognition and search.
- **Every Travelog user with their own Paperless token:** precise rights, but a Co-editor rarely has an account there, and Travelog would store tokens.
- **Links straight to Paperless:** a Co-editor couldn't open them, and nothing would work offline.
- **Paperless share links:** public addresses for personal documents.
- **Linking to the Segment instead of the Leg Option:** closer to one ticket, but a confirmation often covers all Segments, and the booking form makes the Segments anew, which would lose the links.
- **Linking by itself when the booking reference matches:** a wrong link shows a personal document to everyone in the Trip. Travelog only suggests.

## Consequences

- **Paperless may be away.** Rows still show, opening says so, and nothing else waits for it.
- **A link is a permission.** Linking gives everyone in the Trip a document that only its owner could see. Taking the link away takes it back, except for copies already on a phone until it is online again.
- **The document's number is the link.** Another Paperless instance under the same address would show other documents. A title changed in Paperless stays old in Travelog.
- **Files come from our own address,** so anything but PDFs and common images is only a download, and all of them are served with a sandbox and `nosniff`.
- **pdf.js draws PDFs,** because an installed app shows none on Android and only the first page on iOS. It is loaded only for a Document.
- **Phones keep files in a cache of their own,** which signing out deletes; the browser is told to store none.
- **Removed links are kept for a week** for Undo. The history says that a link was made or taken away, not which document, as it outlives the link.
- The unused `attachment` table and `ATTACHMENTS_DIR` are gone.
