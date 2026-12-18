/** What another app shared: Android fills `text`, often with the link inside it, and sometimes `url`. */
export type Shared = { title?: string; text?: string; url?: string };

/** The Inbox fields for a share: the link, a title, and any text that is more than the link. */
export type SharedItem = { url?: string; title?: string; text?: string };

const LINK = /https?:\/\/[^\s<>"]+/i;

/** The first link in a text; sentence punctuation right after it is not part of it. */
function asLink(value: string | undefined) {
  return value?.match(LINK)?.[0].replace(/[.,;:!?)\]]+$/, "");
}

/** Picks the link out of a share and keeps the words around it; null when nothing was shared. */
export function sharedItem({ title, text, url }: Shared): SharedItem | null {
  const link = asLink(url) ?? asLink(text);
  // The text without the link (and the punctuation that ended it), if there is more to it.
  const rest = (link && !asLink(url) ? text?.replace(LINK, "") : text)?.trim();
  const name = title?.trim();
  const item: SharedItem = {
    ...(link && { url: link }),
    ...(name && name !== link && name !== rest && { title: name }),
    ...(rest && { text: rest }),
  };
  return item.url || item.title || item.text ? item : null;
}
