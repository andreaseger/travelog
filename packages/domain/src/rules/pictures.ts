// Pictures from Unsplash for a Trip, a Destination, a day and an Idea (ADR 0011). A person picks each
// of them. A day and a Trip without one of their own borrow one, so a few picks go a long way.

/** A picture as it is stored. Unsplash asks for its own address to be used and for the credit. */
export type Picture = {
  /** The photo's id at Unsplash. */
  id: string;
  /** Unsplash's address of the original; what is shown is a size of it (`pictureUrl`). */
  url: string;
  /** Its page at Unsplash. */
  page: string;
  /** "#a3b1c2": stands in until the picture is there, or without a connection. */
  color: string | null;
  alt: string | null;
  photographer: string;
  /** The photographer's profile at Unsplash. */
  photographerUrl: string;
};

/** The picture something shows. `from` names what it is borrowed from; null when it is its own. */
export type ShownPicture = Picture & { from: string | null };

/** Its own picture, else the first there is to borrow. */
export function shownPicture(
  own: Picture | null | undefined,
  lenders: Iterable<{ name: string; picture: Picture | null }>,
): ShownPicture | null {
  if (own) return { ...own, from: null };
  for (const { name, picture } of lenders) if (picture) return { ...picture, from: name };
  return null;
}

/**
 * The address of a size of the picture, in pixels of the screen. What the address says already has to
 * stay: Unsplash counts by it. Android has the same in rules/Pictures.kt.
 */
export function pictureUrl(picture: Pick<Picture, "url">, width: number, height: number): string {
  const url = new URL(picture.url);
  const size = { w: `${width}`, h: `${height}`, fit: "crop", crop: "entropy", auto: "format", q: "75" };
  for (const [key, value] of Object.entries(size)) url.searchParams.set(key, value);
  return url.toString();
}

/** A link to Unsplash says where it comes from. */
export function unsplashLink(address: string): string {
  const url = new URL(address);
  url.searchParams.set("utm_source", "travelog");
  url.searchParams.set("utm_medium", "referral");
  return url.toString();
}
