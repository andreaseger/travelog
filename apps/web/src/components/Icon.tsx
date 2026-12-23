import type { CSSProperties } from "react";
import styles from "./Icon.module.css";

export type IconProps = {
  /** Material Symbols Sharp name, e.g. `train` or `temple_buddhist`. */
  name: string;
  /** Only on map markers and in the selected phone tab. */
  filled?: boolean;
  /** 20 px; 18 beside small text. */
  size?: number;
  className?: string;
  /** Icons are decoration unless they carry meaning on their own; then give a label, also its tooltip. */
  label?: string;
};

/** A Material Symbols Sharp glyph, thin (300) or filled (400), in the colour of its text and never on a tile. */
export function Icon({ name, filled = false, size = 20, className, label }: IconProps) {
  const style = {
    fontSize: size,
    fontVariationSettings: `"FILL" ${filled ? 1 : 0}, "wght" ${filled ? 400 : 300}`,
  } satisfies CSSProperties;
  return (
    <span
      className={className ? `${styles.icon} ${className}` : styles.icon}
      style={style}
      {...(label ? { role: "img", "aria-label": label, "data-tip": label } : { "aria-hidden": true })}
    >
      {name}
    </span>
  );
}
