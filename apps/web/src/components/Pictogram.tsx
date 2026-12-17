import { ideaCategoryIcons, lineColourForStop } from "../design/tokens.ts";
import { Icon } from "./Icon.tsx";
import styles from "./Pictogram.module.css";

export type IdeaCategory = keyof typeof ideaCategoryIcons;

export type PictogramProps = {
  category: IdeaCategory;
  /** The Stop this belongs to; the tile takes its line colour. Without one the tile is ink. */
  stop?: number;
  /** 28 in rows, 32 on the map, 56 in detail panes. */
  size?: 28 | 32 | 40 | 56;
  /** Done and skipped Visits go grey. */
  muted?: boolean;
};

/** An Idea or Visit's category as a filled icon on a tile in its Stop's colour. */
export function Pictogram({ category, stop, size = 28, muted }: PictogramProps) {
  const background = muted ? undefined : stop ? lineColourForStop(stop).hex : undefined;
  return (
    <span
      className={`${styles.tile} ${muted ? styles.muted : ""}`}
      style={{ width: size, height: size, background, color: background ? "var(--on-stop)" : undefined }}
      aria-hidden="true"
    >
      <Icon name={ideaCategoryIcons[category]} filled size={Math.round(size * 0.64)} />
    </span>
  );
}
