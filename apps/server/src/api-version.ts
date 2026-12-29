/**
 * The API as the Android app sees it (apps/android), which is released apart from the server.
 * docs/adr/0009 says when to raise which:
 *
 * - `current` goes up when something is added that a newer app needs. An app that needs more than this
 *   says that the server has to be updated.
 * - `oldest` goes up when something an app reads or sends is removed or changed. An app that only
 *   knows an older one says that it has to be updated itself. test/android-api.test.ts fails before
 *   that happens by accident.
 */
export const API = { current: 2, oldest: 1 } as const;
