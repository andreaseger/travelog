import type { CSSProperties } from "react";
import styles from "./Icon.module.css";

export type IconProps = {
  /** Material Symbols Sharp name, e.g. `train` or `temple_buddhist`. */
  name: string;
  /** Pictograms and active tabs use the filled style. */
  filled?: boolean;
  size?: number;
  className?: string;
  /** Icons are decoration unless they carry meaning on their own; then give a label. */
  label?: string;
};

/** A Material Symbols Sharp glyph at weight 500. */
export function Icon({ name, filled = false, size = 20, className, label }: IconProps) {
  const style = {
    fontSize: size,
    fontVariationSettings: `"FILL" ${filled ? 1 : 0}, "wght" 500, "opsz" ${Math.min(48, Math.max(20, size))}`,
  } satisfies CSSProperties;
  return (
    <span
      className={className ? `${styles.icon} ${className}` : styles.icon}
      style={style}
      {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}
    >
      {name}
    </span>
  );
}
