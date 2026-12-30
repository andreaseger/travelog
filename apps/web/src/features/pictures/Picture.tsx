import { pictureUrl, unsplashLink, type Picture } from "@travelog/domain/rules";
import { useState, type ReactNode } from "react";
import styles from "./Pictures.module.css";

/** A picture to show; `from` names what it is borrowed from. */
export type Shown = Picture & { from?: string | null };

/**
 * A size of the picture straight from Unsplash, as it asks for. Its colour stands in until it is there,
 * and for good where there is no connection to load it with.
 */
export function PictureImage({
  picture,
  width,
  height,
  alt = "",
}: {
  picture: Picture;
  /** In CSS pixels. */
  width: number;
  height: number;
  /** Empty where the words beside it say what it is. */
  alt?: string;
}) {
  const [failed, setFailed] = useState<string | null>(null);
  if (failed === picture.url) return null;
  const at = (density: number) => pictureUrl(picture, width * density, height * density);
  return (
    <img
      className={styles.image}
      src={at(1)}
      srcSet={`${at(1)}, ${at(2)} 2x`}
      alt={alt}
      loading="lazy"
      decoding="async"
      draggable={false}
      onError={() => setFailed(picture.url)}
    />
  );
}

/** "Mina Example on Unsplash", with the links Unsplash asks for. */
export function PhotoCredit({ picture }: { picture: Picture }) {
  return (
    <>
      Photo:{" "}
      <a href={unsplashLink(picture.photographerUrl)} target="_blank" rel="noreferrer">
        {picture.photographer}
      </a>{" "}
      on{" "}
      <a href={unsplashLink(picture.page)} target="_blank" rel="noreferrer">
        Unsplash
      </a>
    </>
  );
}

/** The picture of what the heading below it names, with who took it and what it is borrowed from. */
export function Cover({
  picture,
  size,
  rounded,
  children,
}: {
  picture: Shown;
  /** `low` where the page is about more than looking at it. */
  size?: "low";
  /** It stands inside a page, not at the edges of a pane. */
  rounded?: boolean;
  /** The button to change it. */
  children?: ReactNode;
}) {
  return (
    <figure
      className={styles.cover}
      data-size={size}
      data-rounded={rounded || undefined}
      style={{ margin: 0, backgroundColor: picture.color ?? undefined }}
    >
      <PictureImage
        picture={picture}
        width={640}
        height={size === "low" ? 200 : 260}
        alt={picture.alt ?? ""}
      />
      <figcaption className={styles.credit}>
        <PhotoCredit picture={picture} />
        {picture.from && ` · from ${picture.from}`}
      </figcaption>
      {children && <span className={styles.change}>{children}</span>}
    </figure>
  );
}

const thumbs = { small: [48, 48], medium: [72, 48], large: [112, 72] } as const;

/** A small picture in a list. The credit is one tap away, with the large one. */
export function Thumb({
  picture,
  size = "medium",
}: {
  picture: Shown | null | undefined;
  size?: keyof typeof thumbs;
}) {
  if (!picture) return null;
  const [width, height] = thumbs[size];
  return (
    <span
      className={styles.thumb}
      data-size={size}
      data-picture=""
      style={{ backgroundColor: picture.color ?? undefined }}
    >
      <PictureImage picture={picture} width={width} height={height} />
    </span>
  );
}
