import { fetchJson } from "./http.ts";
import { type FoundPicture, IntegrationError, type PictureProvider } from "./types.ts";

const API = "https://api.unsplash.com";

type Photo = {
  id: string;
  color: string | null;
  alt_description: string | null;
  /** One of Unsplash+, which the free licence doesn't cover. */
  premium?: boolean;
  urls: { raw: string };
  links: { html: string; download_location: string };
  user: { name: string; links: { html: string } };
};

const found = (photo: Photo): FoundPicture => ({
  id: photo.id,
  url: photo.urls.raw,
  page: photo.links.html,
  color: photo.color,
  alt: photo.alt_description,
  photographer: photo.user.name,
  photographerUrl: photo.user.links.html,
  reportTo: photo.links.download_location,
});

/**
 * Unsplash (https://unsplash.com/documentation). Its rules shape what we do: pictures load from its own
 * address, the photographer is named, and picking a photo is reported. Loading pictures doesn't count
 * towards the quota, only what is asked here.
 */
export function createUnsplash(accessKey: string, fetchFn: typeof fetch = fetch): PictureProvider {
  const ask = async <T>(url: string): Promise<T> => {
    try {
      return await fetchJson<T>(fetchFn, "Unsplash", url, {
        headers: { authorization: `Client-ID ${accessKey}`, "accept-version": "v1" },
      });
    } catch (err) {
      const status = err instanceof IntegrationError ? err.upstreamStatus : undefined;
      if (status === 403 || status === 429)
        throw new IntegrationError(
          "Unsplash has no more searches for now. Try again in an hour.",
          503,
          status,
        );
      if (status === 401)
        throw new IntegrationError("Unsplash doesn't accept UNSPLASH_ACCESS_KEY", 502, status);
      throw err;
    }
  };
  return {
    async search(text) {
      const query = new URLSearchParams({
        query: text,
        per_page: "30",
        orientation: "landscape",
        content_filter: "high",
      });
      const { results } = await ask<{ results: Photo[] }>(`${API}/search/photos?${query}`);
      return results.filter((photo) => !photo.premium).map(found);
    },
    async photo(id) {
      try {
        return found(await ask<Photo>(`${API}/photos/${encodeURIComponent(id)}`));
      } catch (err) {
        if (err instanceof IntegrationError && err.upstreamStatus === 404) return null;
        throw err;
      }
    },
    async picked({ reportTo }) {
      // The key goes along, so only to Unsplash.
      if (new URL(reportTo).origin !== API) throw new IntegrationError("Not an address of Unsplash");
      await ask(reportTo);
    },
  };
}
