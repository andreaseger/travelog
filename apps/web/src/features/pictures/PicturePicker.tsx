import { unsplashLink, type Picture } from "@travelog/domain/rules";
import { useState } from "react";
import { Button, FilterChip, IconButton, Loading, Sheet, TextField } from "../../components/index.ts";
import { useIsOnline } from "../../data/connectivity.ts";
import { useFoundPictures } from "../../data/pictures.ts";
import { PhotoCredit, PictureImage, type Shown } from "./Picture.tsx";
import styles from "./Pictures.module.css";

/** Finds a picture at Unsplash and picks it with one tap. It opens with what `searches` begins with. */
export function PicturePicker({
  name,
  searches,
  picture,
  saving,
  onPick,
  onClose,
}: {
  /** What it is for. */
  name: string;
  /** What to look for, each one tap away. */
  searches: readonly string[];
  /** The one shown now, its own or borrowed. */
  picture: Shown | null;
  /** The id of the photo being saved. */
  saving: string | null | undefined;
  onPick: (photo: Picture | null) => void;
  onClose: () => void;
}) {
  const online = useIsOnline();
  // What to look for may still be loading.
  const first = searches[0] ?? "";
  const [typed, setTyped] = useState<string | null>(null);
  const [asked, setAsked] = useState<string | null>(null);
  const text = typed ?? first;
  const search = asked ?? first;
  const query = useFoundPictures(search);
  const look = (words: string) => {
    setTyped(words);
    setAsked(words.trim());
  };
  const found = query.data;
  return (
    <Sheet open title={`Picture for ${name}`} onClose={onClose}>
      <div className={styles.picker}>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            look(text);
          }}
        >
          <TextField
            label="Search Unsplash"
            type="search"
            enterKeyHint="search"
            autoComplete="off"
            maxLength={200}
            value={text}
            onChange={(event) => setTyped(event.target.value)}
            suffix={<IconButton type="submit" icon="search" label="Search" />}
          />
        </form>
        {searches.length > 1 && (
          <fieldset className={styles.chips} aria-label="Look for">
            {searches.map((words) => (
              <FilterChip key={words} label={words} pressed={words === search} onClick={() => look(words)} />
            ))}
          </fieldset>
        )}
        {picture && (
          <div className={styles.now}>
            <p className={styles.muted}>
              {picture.from ? `Now from ${picture.from}` : <PhotoCredit picture={picture} />}
            </p>
            {!picture.from && (
              <Button variant="text" busy={saving === null} onClick={() => onPick(null)}>
                Remove picture
              </Button>
            )}
          </div>
        )}
        {found?.length ? (
          <ul className={styles.found} aria-label="Pictures found" aria-busy={query.isFetching || undefined}>
            {found.map((photo) => (
              <li key={photo.id}>
                <button
                  type="button"
                  className={styles.photo}
                  style={{ backgroundColor: photo.color ?? undefined }}
                  aria-label={photo.alt ?? `Photo by ${photo.photographer}`}
                  aria-pressed={photo.id === picture?.id}
                  aria-busy={photo.id === saving || undefined}
                  disabled={saving !== undefined}
                  onClick={() => onPick(photo)}
                >
                  <PictureImage picture={photo} width={176} height={117} />
                </button>
                <a
                  className={styles.by}
                  href={unsplashLink(photo.photographerUrl)}
                  target="_blank"
                  rel="noreferrer"
                >
                  {photo.photographer}
                </a>
              </li>
            ))}
          </ul>
        ) : found ? (
          <p className={styles.muted}>No pictures for “{search}”. Try the name of the city.</p>
        ) : !online ? (
          <p className={styles.muted}>Looking for pictures needs a connection.</p>
        ) : query.isError ? (
          <p className={styles.muted} role="alert">
            {query.error.message}
          </p>
        ) : (
          search && <Loading />
        )}
      </div>
    </Sheet>
  );
}
