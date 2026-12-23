# Documents from Paperless-ngx

Booking confirmations, tickets and the like stay in your Paperless-ngx. Travelog links to them, shows them, uploads new ones, and offers what you tag "Travel" in the Inbox. It never changes or deletes a document in Paperless.

You need Paperless-ngx 3.x and an account there that may add users and workflows. The steps were tried with 3.6.3.

## In Paperless

Travelog gets a user of its own that sees only what you tag. Don't give it your own token: whoever it belongs to, Travelog can search everything that person can see.

1. **Add the user.** Users & Groups → Add User:
   - Username `travelog` and a long password.
   - Switch **Admin** off (it is on at first) and leave Superuser off.
   - Tick these permissions and nothing else, then Save:

   | Type          | Add | Change | Delete | View |
   | ------------- | --- | ------ | ------ | ---- |
   | Document      | yes |        |        | yes  |
   | Tag           | yes | yes    |        | yes  |
   | PaperlessTask |     |        |        | yes  |

2. **Make the tag.** Attributes → Tags → Create:
   - Name `Travel`.
   - Matching algorithm **None**, unless Paperless should learn by itself which documents get it.
   - Under Edit Permissions → View → Users, pick `travelog`. Save.

   If you have the tag already, edit it and add `travelog` there.

3. **Let both of you see what has the tag.** Workflows → Add Workflow:
   - Name `Travelog`, Sort order `1` (it can't be saved without one).
   - Triggers → Add Trigger, type **Document Added**. Add filter → **Has any of these tags** → `Travel`.
   - Add Trigger again, type **Document Updated**, with the same filter.
   - Actions → Add Action, type **Assignment**:
     - Assign **view** permissions → Users: `travelog`.
     - Assign **edit** permissions → Users: your own user. Files uploaded from Travelog belong to `travelog`; without this you may not see them.
   - Save.

   People who could see a document before still can. Deleting a file that was uploaded from Travelog takes an admin, because it isn't yours.

4. **Get the token** of the new user:

   ```sh
   curl -d username=travelog -d password='<its password>' https://paperless.example.com/api/token/
   ```

   The answer is `{"token":"…"}`.

**Documents that had the tag before the workflow** aren't shared yet. Save each one again, or select them in the document list and give `travelog` the right to view them.

**Documents without an owner are visible to every user in Paperless**, so also to Travelog. The person named in `PAPERLESS_USER` then finds them when searching in Travelog, whatever tag they have. Give them an owner if you don't want that.

## In Travelog

| Variable                | What it does                                                                                                          |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `PAPERLESS_URL`         | Paperless as the Travelog server reaches it, e.g. `http://paperless:8000`. Without it there are no Documents.         |
| `PAPERLESS_TOKEN`       | The token from step 4. Or `PAPERLESS_TOKEN_FILE`, the path of a file that holds it.                                   |
| `PAPERLESS_USER`        | Your email in Travelog. Only this person searches Paperless, gets suggestions and sees new documents in the Inbox.    |
| `PAPERLESS_PUBLIC_URL`  | Paperless as your browser reaches it, for "Open in Paperless", if that is another address.                            |
| `PAPERLESS_TAG`         | The name of the tag, if it isn't `Travel`.                                                                            |
| `PAPERLESS_MAX_MB`      | The largest upload in MB, 25 if not set.                                                                              |

Restart Travelog and open Settings → Documents: it says "Connected to Paperless 3.6.3", or what is wrong.

If `PAPERLESS_URL` uses another host name than Paperless's own `PAPERLESS_URL` setting, add that name to `PAPERLESS_ALLOWED_HOSTS` in Paperless.

## Good to know

- **Who sees what:** everyone in a Trip can open what is linked in it, and can upload and take links away. Nobody else can. Share links, the calendar feed and exports never contain Documents.
- **The Inbox** starts with the first connection, so an old archive doesn't flood it. Older documents are found with the search under "+" in a Documents section.
- **Tags for each Trip:** the first upload in a Trip makes a tag with the Trip's name below `Travel`. Rename the Trip and that tag follows. Without the right to add tags, uploads only get `Travel`, and Settings says so.
- **Don't point Travelog at another Paperless later:** links hold the number of a document, and in another Paperless that number is another document.
- **Backups:** Travelog's database has the links, Paperless has the files.
